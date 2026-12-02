import type { Grupo, TipoAjuste, TipoDivisao } from './api'

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const decimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dataCurta = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })
const dataComHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const chaveRecentes = 'rachacontas:grupos-recentes'

export const divisoes: Record<TipoDivisao, string> = {
  igual: 'Igual para todos',
  com_exclusao: 'Igual entre pessoas selecionadas',
  percentual: 'Por porcentagem',
  por_consumo: 'Pelo consumo de cada pessoa',
}

export const ajustes: Record<TipoAjuste, string> = {
  taxa_servico: 'Taxa de serviço',
  gorjeta: 'Gorjeta',
  couvert: 'Couvert',
  desconto: 'Desconto',
}

export const moeda = (centavos: number) => reais.format(centavos / 100)
export const valorCampo = (centavos: number) => decimal.format(centavos / 100)
export const ajustePercentual = (tipo: TipoAjuste) => tipo === 'taxa_servico' || tipo === 'gorjeta'

function dataLocal(data: string) {
  // As datas UTC geradas pelo SQLite chegam sem o sufixo do fuso.
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(data) ? data : `${data}Z`)
}

export const dataDespesa = (data: string) => dataCurta.format(dataLocal(data)).replace('.', '')
export const dataHora = (data: string) => dataComHora.format(dataLocal(data))

export function lerCentavos(entrada: string) {
  const partes = /^(\d{1,9}|\d{1,3}(?:\.\d{3}){1,2})(?:,(\d{1,2}))?$/.exec(entrada.trim())
  if (!partes) return null
  return Number(partes[1].replaceAll('.', '')) * 100 + Number((partes[2] ?? '').padEnd(2, '0'))
}

export function erroLegivel(erro: unknown) {
  return erro instanceof Error ? erro.message : 'Não foi possível concluir a operação.'
}

export function idDoGrupo(texto: string): number | null {
  const valor = texto.trim()
  if (!/^\d+$/.test(valor)) return null
  const id = Number(valor)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export function enderecoDoGrupo(id: number) {
  return `?grupo=${id}`
}

export function gruposRecentes(): Pick<Grupo, 'id' | 'nome'>[] {
  try {
    const dados: unknown = JSON.parse(localStorage.getItem(chaveRecentes) ?? '[]')
    if (Array.isArray(dados)) {
      return dados.filter((grupo) => grupo && Number.isSafeInteger(grupo.id) && typeof grupo.nome === 'string')
    }
  } catch {
    // Os grupos continuam acessíveis pelo link.
  }
  return []
}

export function lembrarGrupo({ id, nome }: Grupo) {
  try {
    const recentes = gruposRecentes().filter((grupo) => grupo.id !== id)
    localStorage.setItem(chaveRecentes, JSON.stringify([{ id, nome }, ...recentes].slice(0, 12)))
  } catch {
    // A lista de visitas não é necessária para abrir um grupo.
  }
}

export function dadosDaPrevia() {
  try {
    return localStorage.getItem('rachacontas:v1')
  } catch {
    return null
  }
}
