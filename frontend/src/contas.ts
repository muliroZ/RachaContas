export type Participante = { id: number; nome: string }

export type Despesa = {
  id: number
  descricao: string
  pagador_id: number
  criado_em: string
  valor: number
  excluidos: number[]
}

export type Grupo = {
  id: number
  nome: string
  participantes: Participante[]
  despesas: Despesa[]
  exemplo?: boolean
}

export type Transferencia = { de: number; para: number; valor: number }

export type Contas = { grupos: Grupo[]; grupoAtual: number }

const chave = 'rachacontas:v1'

const exemplo: Contas = {
  grupoAtual: 1,
  grupos: [{
    id: 1,
    nome: 'Fim de semana em Porto',
    exemplo: true,
    participantes: [
      { id: 1, nome: 'Luiza' },
      { id: 2, nome: 'Pedro' },
      { id: 3, nome: 'Camila' },
    ],
    despesas: [
      { id: 1, descricao: 'Hospedagem', pagador_id: 1, criado_em: '2026-10-16T15:00:00-03:00', valor: 36900, excluidos: [] },
      { id: 2, descricao: 'Mercado', pagador_id: 2, criado_em: '2026-10-17T10:00:00-03:00', valor: 9680, excluidos: [] },
      { id: 3, descricao: 'Almoço na praia', pagador_id: 3, criado_em: '2026-10-17T13:00:00-03:00', valor: 12500, excluidos: [] },
      { id: 4, descricao: 'Estacionamento', pagador_id: 1, criado_em: '2026-10-18T16:00:00-03:00', valor: 3800, excluidos: [] },
    ],
  }],
}

export function carregarContas(): Contas {
  try {
    const salvo = localStorage.getItem(chave)
    if (salvo) return JSON.parse(salvo) as Contas
  } catch {
    // O exemplo continua disponível quando o armazenamento não pode ser lido.
  }
  return exemplo
}

export function salvarContas(contas: Contas) {
  localStorage.setItem(chave, JSON.stringify(contas))
}

export function proximoId(registros: { id: number }[]) {
  return registros.reduce((maior, registro) => Math.max(maior, registro.id), 0) + 1
}

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const dataCurta = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })

export function moeda(centavos: number) {
  return reais.format(centavos / 100)
}

export function dataDespesa(data: string) {
  return dataCurta.format(new Date(data)).replace('.', '')
}

export function lerCentavos(entrada: string) {
  const partes = /^(\d{1,9}|\d{1,3}(?:\.\d{3}){1,2})(?:,(\d{1,2}))?$/.exec(entrada.trim())
  if (!partes) return null

  const inteiros = Number(partes[1].replaceAll('.', ''))
  const centavos = inteiros * 100 + Number((partes[2] ?? '').padEnd(2, '0'))
  return centavos > 0 ? centavos : null
}

export function calcularAcerto(grupo: Grupo) {
  const saldos = new Map(grupo.participantes.map(({ id }) => [id, 0]))
  let total = 0

  for (const despesa of grupo.despesas) {
    total += despesa.valor
    saldos.set(despesa.pagador_id, saldos.get(despesa.pagador_id)! + despesa.valor)

    const pessoas = grupo.participantes.filter(({ id }) => !despesa.excluidos.includes(id))
    const parcela = Math.floor(despesa.valor / pessoas.length)
    const resto = despesa.valor % pessoas.length

    // Distribui os centavos que sobram na ordem dos participantes, como a API.
    pessoas.forEach(({ id }, indice) => {
      saldos.set(id, saldos.get(id)! - parcela - Number(indice < resto))
    })
  }

  const transferencias: Transferencia[] = []
  const ordenar = (a: { saldo: number; id: number }, b: { saldo: number; id: number }) =>
    b.saldo - a.saldo || a.id - b.id
  const credores = [...saldos].filter(([, saldo]) => saldo > 0).map(([id, saldo]) => ({ id, saldo }))
  const devedores = [...saldos].filter(([, saldo]) => saldo < 0).map(([id, saldo]) => ({ id, saldo: -saldo }))

  while (credores.length && devedores.length) {
    const [credor] = credores.sort(ordenar)
    const [devedor] = devedores.sort(ordenar)
    const valor = Math.min(credor.saldo, devedor.saldo)
    transferencias.push({ de: devedor.id, para: credor.id, valor })
    credor.saldo -= valor
    devedor.saldo -= valor
    if (!credor.saldo) credores.shift()
    if (!devedor.saldo) devedores.shift()
  }

  return { total, transferencias }
}
