export type Participante = { id: number; nome: string }
export type Grupo = { id: number; nome: string; participantes: Participante[] }
export type TipoDivisao = 'igual' | 'com_exclusao' | 'percentual' | 'por_consumo'
export type TipoAjuste = 'taxa_servico' | 'gorjeta' | 'couvert' | 'desconto'

export type Item = {
  nome: string
  valor: number | null
  consumidores: number[]
  filhos: Item[]
}

export type Ajuste = { tipo: TipoAjuste; valor: number; ordem: number }

export type DespesaIn = {
  descricao: string
  pagador_id: number
  tipo_divisao: TipoDivisao
  params_divisao: { excluidos?: number[]; percentuais_bps?: Record<string, number> }
  itens: Item[]
  ajustes: Ajuste[]
}

export type Despesa = DespesaIn & { id: number; criado_em: string; total: number | null }
export type Transferencia = { de: number; para: number; valor: number }
export type Fechamento = { saldos: Record<string, number>; transferencias: Transferencia[] }

export type Registro = {
  id: number
  tipo: 'criar_despesa' | 'editar_despesa' | 'excluir_despesa'
  desfeito: boolean
  criado_em: string
  estado_antes: { descricao: string } | null
  estado_depois: { descricao: string } | null
}

export type Notificacao = { id: number; mensagem: string; lida: boolean; criado_em: string }

export type ValorDespesa = {
  subtotal: number
  total: number
  ajustes: (Pick<Ajuste, 'tipo' | 'ordem'> & { diferenca: number; total_parcial: number })[]
}

export class ErroApi extends Error {
  status: number
  detalhes: string[]

  constructor(mensagem: string, status: number, detalhes: string[] = []) {
    super(mensagem)
    this.status = status
    this.detalhes = detalhes
  }
}

async function solicitar<T>(rota: string, opcoes?: RequestInit): Promise<T> {
  let resposta: Response
  try {
    resposta = await fetch(`/api${rota}`, opcoes)
  } catch (erro) {
    if (opcoes?.signal?.aborted) throw erro
    throw new ErroApi('Não foi possível conectar ao servidor. Tente novamente.', 0)
  }

  if (resposta.status === 204) return undefined as T
  const dados = await resposta.json().catch(() => null)
  if (!resposta.ok) {
    const mensagem = dados?.erro ?? (resposta.status === 404
      ? 'O registro solicitado não foi encontrado.'
      : 'O servidor não conseguiu concluir a solicitação. Tente novamente.')
    const detalhes = Array.isArray(dados?.detalhes)
      ? dados.detalhes.filter((detalhe: unknown) => typeof detalhe === 'string')
      : []
    throw new ErroApi(mensagem, resposta.status, detalhes)
  }
  if (dados === null) throw new ErroApi('O servidor devolveu uma resposta inválida.', resposta.status)
  return dados as T
}

function json(method: string, dados: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dados),
  }
}

export const api = {
  grupo: (id: number, signal?: AbortSignal) => solicitar<Grupo>(`/grupos/${id}`, { signal }),
  criarGrupo: (nome: string, pessoas: string[]) =>
    solicitar<Grupo>('/grupos', json('POST', { nome, participantes: pessoas.map((nome) => ({ nome })) })),
  adicionarPessoa: (id: number, nome: string) =>
    solicitar<Participante>(`/grupos/${id}/participantes`, json('POST', { nome })),
  despesas: (id: number, signal?: AbortSignal) =>
    solicitar<Despesa[]>(`/grupos/${id}/despesas?com_totais=1`, { signal }),
  salvarDespesa: (grupo: number, dados: DespesaIn, id?: number) => id === undefined
    ? solicitar<unknown>(`/grupos/${grupo}/despesas`, json('POST', dados))
    : solicitar<unknown>(`/despesas/${id}`, json('PUT', dados)),
  excluirDespesa: (id: number) => solicitar<void>(`/despesas/${id}`, { method: 'DELETE' }),
  valor: (id: number, signal?: AbortSignal) => solicitar<ValorDespesa>(`/despesas/${id}/valor`, { signal }),
  divisao: (id: number, signal?: AbortSignal) =>
    solicitar<{ parcelas: Record<string, number> }>(`/despesas/${id}/divisao`, { signal }),
  fechamento: (id: number, signal?: AbortSignal) =>
    solicitar<Fechamento>(`/grupos/${id}/fechamento`, { signal }),
  historico: (id: number, signal?: AbortSignal) => solicitar<Registro[]>(`/grupos/${id}/historico`, { signal }),
  reaplicar: (id: number, acao: 'desfazer' | 'refazer') =>
    solicitar<unknown>(`/grupos/${id}/${acao}`, { method: 'POST' }),
  importar: (id: number, dados: FormData) =>
    solicitar<{ total_importados: number }>(`/grupos/${id}/importar`, { method: 'POST', body: dados }),
  avisos: (id: number, signal?: AbortSignal) =>
    solicitar<Notificacao[]>(`/participantes/${id}/notificacoes`, { signal }),
  marcarAviso: (id: number, lida: boolean) =>
    solicitar<Notificacao>(`/notificacoes/${id}`, json('PATCH', { lida })),
}
