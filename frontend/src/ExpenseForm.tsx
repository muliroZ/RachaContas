import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Ajuste, Despesa, DespesaIn, Grupo, Item, TipoAjuste, TipoDivisao } from './api'
import { ajustePercentual, ajustes, divisoes, lerCentavos, valorCampo } from './contas'
import { FormError } from './Dialogs'

type ItemEditavel = {
  chave: number
  nome: string
  valor: string
  grupo: boolean
  consumidores: number[]
  filhos: ItemEditavel[]
}

type AjusteEditavel = { chave: number; tipo: TipoAjuste; valor: string }

function ItemFields({ itens, onChange, criar, pessoas, consumo }: {
  itens: ItemEditavel[]
  onChange: (itens: ItemEditavel[]) => void
  criar: (grupo: boolean) => ItemEditavel
  pessoas: Grupo['participantes']
  consumo: boolean
}) {
  return (
    <div className="item-fields">
      {itens.map((item, indice) => {
        const atualizar = (mudancas: Partial<ItemEditavel>) =>
          onChange(itens.map((atual) => atual.chave === item.chave ? { ...item, ...mudancas } : atual))

        return (
          <fieldset className="item-editor" key={item.chave}>
            <legend>{item.grupo ? 'Grupo de itens' : 'Item'} {indice + 1}</legend>
            <div className="item-editor-fields">
              <label className="field">
                {item.grupo ? 'Nome do grupo de itens' : 'Nome do item'}
                <input value={item.nome} maxLength={200} onChange={(event) => atualizar({ nome: event.target.value })} />
              </label>
              {!item.grupo && <label className="field">
                Valor do item
                <input inputMode="decimal" placeholder="0,00" maxLength={14} value={item.valor} onChange={(event) => atualizar({ valor: event.target.value })} />
              </label>}
              <button type="button" className="icon-button" aria-label={`Remover ${item.grupo ? 'grupo de itens' : 'item'} ${indice + 1}`} onClick={() => onChange(itens.filter(({ chave }) => chave !== item.chave))}>×</button>
            </div>
            {item.grupo && <ItemFields itens={item.filhos} onChange={(filhos) => atualizar({ filhos })} criar={criar} pessoas={pessoas} consumo={consumo} />}
            {!item.grupo && consumo && (
              <fieldset className="checklist">
                <legend>Quem consumiu?</legend>
                {pessoas.map(({ id, nome }) => (
                  <label key={id}>
                    <input type="checkbox" checked={item.consumidores.includes(id)} onChange={(event) => atualizar({
                      consumidores: event.target.checked ? [...item.consumidores, id] : item.consumidores.filter((pessoa) => pessoa !== id),
                    })} />
                    {nome}
                  </label>
                ))}
              </fieldset>
            )}
          </fieldset>
        )
      })}
      <div className="item-actions">
        <button type="button" className="text-button" onClick={() => onChange([...itens, criar(false)])}>+ Adicionar item</button>
        <button type="button" className="text-button" onClick={() => onChange([...itens, criar(true)])}>+ Adicionar grupo de itens</button>
      </div>
    </div>
  )
}

function prepararItem(item: ItemEditavel, consumo: boolean): Item {
  const nome = item.nome.trim()
  if (!nome) throw new Error('Informe o nome de cada item ou grupo de itens.')
  if (item.grupo) {
    if (!item.filhos.length) throw new Error(`Adicione pelo menos um item ao grupo “${nome}”.`)
    return { nome, valor: null, consumidores: [], filhos: item.filhos.map((filho) => prepararItem(filho, consumo)) }
  }
  const valor = lerCentavos(item.valor)
  if (valor === null) throw new Error(`Informe um valor válido para “${nome}”.`)
  if (consumo && valor > 0 && !item.consumidores.length) throw new Error(`Selecione quem consumiu “${nome}”.`)
  return { nome, valor, consumidores: item.consumidores, filhos: [] }
}

function itensEditaveis(itens: Item[], proxima: { atual: number }): ItemEditavel[] {
  return itens.map((item) => ({
    chave: proxima.atual++,
    nome: item.nome,
    valor: item.valor === null ? '' : valorCampo(item.valor),
    grupo: item.filhos.length > 0 || item.valor === null,
    consumidores: item.consumidores,
    filhos: itensEditaveis(item.filhos, proxima),
  }))
}

export function ExpenseForm({ grupo, despesa, onSave, onDelete, ocupado, erro }: {
  grupo: Grupo
  despesa?: Despesa
  onSave: (dados: DespesaIn) => void
  onDelete: () => void
  ocupado: boolean
  erro: unknown
}) {
  const proximaChave = useRef(0)
  const [itens, setItens] = useState(() => itensEditaveis(despesa?.itens ?? [], { atual: -1_000_000 }))
  const [tipo, setTipo] = useState<TipoDivisao>(despesa?.tipo_divisao ?? 'igual')
  const [valor, setValor] = useState(itens[0]?.valor ?? (despesa ? '0,00' : ''))
  const [discriminada, setDiscriminada] = useState(
    tipo === 'por_consumo' || itens.length > 1 || itens.some((item) => item.grupo || item.consumidores.length || item.nome !== despesa?.descricao),
  )
  const [incluidos, setIncluidos] = useState(() => grupo.participantes
    .filter(({ id }) => !despesa?.params_divisao.excluidos?.includes(id)).map(({ id }) => id))
  const [percentuais, setPercentuais] = useState<Record<string, string>>(() => Object.fromEntries(
    grupo.participantes.map(({ id }) => [id, despesa?.tipo_divisao === 'percentual'
      ? valorCampo(despesa.params_divisao.percentuais_bps?.[id] ?? 0) : '']),
  ))
  const [ajustesEditaveis, setAjustes] = useState<AjusteEditavel[]>(() =>
    (despesa?.ajustes ?? []).map(({ tipo, valor }, indice) => ({ chave: -indice - 1, tipo, valor: valorCampo(valor) })))
  const [confirmando, setConfirmando] = useState(false)
  const [erroLocal, setErroLocal] = useState<unknown>(null)
  const nomeDespesa = useRef<HTMLInputElement>(null)

  function criarItem(grupo: boolean): ItemEditavel {
    return { chave: proximaChave.current++, nome: '', valor: '', grupo, consumidores: [], filhos: [] }
  }

  function ativarItens() {
    setDiscriminada(true)
    if (itens.length <= 1 && !discriminada) {
      setItens([{ ...criarItem(false), nome: nomeDespesa.current?.value.trim() ?? '', valor }])
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setErroLocal(null)

    try {
      const descricao = String(form.get('descricao') ?? '').trim()
      if (!descricao) throw new Error('Informe a descrição da despesa.')
      const pagador_id = Number(form.get('pagador'))
      const params_divisao: DespesaIn['params_divisao'] = {}
      if (tipo === 'com_exclusao') {
        if (!incluidos.length) throw new Error('Selecione pelo menos uma pessoa para dividir a despesa.')
        params_divisao.excluidos = grupo.participantes.filter(({ id }) => !incluidos.includes(id)).map(({ id }) => id)
      }
      if (tipo === 'percentual') {
        const parcelas: Record<string, number> = {}
        for (const { id, nome } of grupo.participantes) {
          const percentual = lerCentavos(percentuais[id] ?? '')
          if (percentual === null || percentual > 10_000) throw new Error(`Informe uma porcentagem de 0 a 100 para ${nome}.`)
          parcelas[id] = percentual
        }
        if (Object.values(parcelas).reduce((soma, percentual) => soma + percentual, 0) !== 10_000) {
          throw new Error('As porcentagens devem somar 100%.')
        }
        params_divisao.percentuais_bps = parcelas
      }

      const itensDaDespesa = discriminada
        ? itens.map((item) => prepararItem(item, tipo === 'por_consumo'))
        : [prepararItem({ chave: 0, nome: descricao, valor, grupo: false, consumidores: [], filhos: [] }, false)]
      if (!itensDaDespesa.length) throw new Error('Adicione pelo menos um item.')

      const ajustesDaDespesa: Ajuste[] = ajustesEditaveis.map(({ tipo, valor }, ordem) => {
        const centavos = lerCentavos(valor)
        if (centavos === null) throw new Error(`Informe um valor válido para o ajuste “${ajustes[tipo]}”.`)
        return { tipo, valor: centavos, ordem }
      })

      onSave({ descricao, pagador_id, tipo_divisao: tipo, params_divisao, itens: itensDaDespesa, ajustes: ajustesDaDespesa })
    } catch (falha) {
      setErroLocal(falha)
    }
  }

  return (
    <>
      <form onSubmit={submit} hidden={confirmando} aria-busy={ocupado}>
        <fieldset className="form" disabled={ocupado}>
          <label className="field">
            Descrição
            <input ref={nomeDespesa} name="descricao" defaultValue={despesa?.descricao} maxLength={200} placeholder="Ex.: Almoço na praia" required autoFocus />
          </label>
          <div className={discriminada ? 'form' : 'field-pair'}>
            {!discriminada && <div className="field">
              <label htmlFor="despesa-valor">Valor</label>
              <span className="input-money">
                <span aria-hidden="true">R$</span>
                <input id="despesa-valor" value={valor} onChange={(event) => setValor(event.target.value)} inputMode="decimal" maxLength={14} placeholder="0,00" required />
              </span>
            </div>}
            <label className="field">
              Quem pagou?
              <select name="pagador" defaultValue={despesa?.pagador_id ?? ''} required>
                <option value="" disabled>Selecione</option>
                {grupo.participantes.map(({ id, nome }) => <option key={id} value={id}>{nome}</option>)}
              </select>
            </label>
          </div>
          <label className="field">
            Forma de divisão
            <select value={tipo} onChange={(event) => {
              const tipo = event.target.value as TipoDivisao
              setTipo(tipo)
              if (tipo === 'por_consumo' && !discriminada) ativarItens()
            }}>
              {Object.entries(divisoes).map(([valor, label]) => <option key={valor} value={valor}>{label}</option>)}
            </select>
          </label>
          {tipo === 'com_exclusao' && (
            <fieldset className="checklist">
              <legend>Quem entra na divisão?</legend>
              {grupo.participantes.map(({ id, nome }) => (
                <label key={id}><input type="checkbox" checked={incluidos.includes(id)} onChange={(event) =>
                  setIncluidos(event.target.checked ? [...incluidos, id] : incluidos.filter((pessoa) => pessoa !== id))
                } />{nome}</label>
              ))}
            </fieldset>
          )}
          {tipo === 'percentual' && (
            <fieldset className="percent-list">
              <legend>Porcentagem por pessoa</legend>
              {grupo.participantes.map(({ id, nome }) => (
                <label key={id}><span>{nome}</span>
                  <input aria-label={`Porcentagem de ${nome}`} value={percentuais[id]} onChange={(event) => setPercentuais({ ...percentuais, [id]: event.target.value })} inputMode="decimal" placeholder="0,00" maxLength={6} />
                  <span aria-hidden="true">%</span>
                </label>
              ))}
            </fieldset>
          )}
          {discriminada ? (
            <fieldset>
              <legend>Itens da despesa</legend>
              <ItemFields itens={itens} onChange={setItens} criar={criarItem} pessoas={grupo.participantes} consumo={tipo === 'por_consumo'} />
            </fieldset>
          ) : <button className="text-button" type="button" onClick={ativarItens}>+ Discriminar itens</button>}

          <details className="form-details" open={ajustesEditaveis.length ? true : undefined}>
            <summary>Taxas, gorjeta e descontos</summary>
            {ajustesEditaveis.map((ajuste, indice) => {
              const atualizar = (dados: Partial<AjusteEditavel>) =>
                setAjustes(ajustesEditaveis.map((atual) => atual.chave === ajuste.chave ? { ...atual, ...dados } : atual))
              return (
                <fieldset className="adjustment-fields" key={ajuste.chave}>
                  <legend>Ajuste {indice + 1}</legend>
                  <label className="field">
                    Tipo
                    <select value={ajuste.tipo} onChange={(event) => atualizar({ tipo: event.target.value as TipoAjuste })}>
                      {Object.entries(ajustes).map(([valor, label]) => <option key={valor} value={valor}>{label}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    {ajustePercentual(ajuste.tipo) ? 'Porcentagem (%)' : 'Valor (R$)'}
                    <input value={ajuste.valor} onChange={(event) => atualizar({ valor: event.target.value })} inputMode="decimal" placeholder="0,00" maxLength={14} />
                  </label>
                  <button type="button" className="icon-button" aria-label={`Remover ajuste ${indice + 1}`} onClick={() => setAjustes(ajustesEditaveis.filter(({ chave }) => chave !== ajuste.chave))}>×</button>
                </fieldset>
              )
            })}
            <button type="button" className="text-button" onClick={() => setAjustes([...ajustesEditaveis, {
              chave: proximaChave.current++, tipo: 'taxa_servico', valor: '',
            }])}>+ Adicionar ajuste</button>
          </details>
          <FormError erro={erroLocal ?? erro} />
          <div className={`form-actions${despesa ? ' form-actions-pair' : ''}`}>
            {despesa && <button type="button" className="text-button text-danger" onClick={() => { setConfirmando(true); setErroLocal(null) }}>Excluir despesa</button>}
            <button type="submit" className="button button-primary">{ocupado ? 'Salvando…' : despesa ? 'Salvar alterações' : 'Adicionar despesa'}</button>
          </div>
        </fieldset>
      </form>
      {confirmando && <div className="form">
        <p>Excluir <strong>{despesa?.descricao}</strong>? O acerto será recalculado.</p>
        <FormError erro={erro} />
        <div className="form-actions form-actions-pair">
          <button type="button" disabled={ocupado} className="button button-outline" ref={(button) => button?.focus()} onClick={() => setConfirmando(false)}>Voltar</button>
          <button type="button" disabled={ocupado} className="button button-danger" onClick={onDelete}>{ocupado ? 'Excluindo…' : 'Excluir despesa'}</button>
        </div>
      </div>}
    </>
  )
}
