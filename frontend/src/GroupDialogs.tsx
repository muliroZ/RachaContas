import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { Despesa, Grupo, Item, Notificacao, Registro, ValorDespesa } from './api'
import { ajustes, dataHora, divisoes, moeda } from './contas'
import { FormError } from './Dialogs'

const operacoes: Record<Registro['tipo'], string> = {
  criar_despesa: 'Despesa adicionada',
  editar_despesa: 'Despesa editada',
  excluir_despesa: 'Despesa excluída',
}

export function HistoryList({ registros }: { registros: Registro[] }) {
  if (!registros.length) return <p className="form-hint">Nenhuma alteração registrada.</p>

  return (
    <ul className="activity-list">
      {registros.map((registro) => (
        <li key={registro.id}>
          <strong>{registro.estado_depois?.descricao ?? registro.estado_antes?.descricao ?? 'Despesa'}</strong>
          <span>
            {operacoes[registro.tipo]}
            {registro.desfeito && <span className="activity-tag">Desfeita</span>}
          </span>
          <time dateTime={registro.criado_em}>{dataHora(registro.criado_em)}</time>
        </li>
      ))}
    </ul>
  )
}

export function ShareGroup() {
  const campo = useRef<HTMLInputElement>(null)
  const [aviso, setAviso] = useState('')

  async function copiar() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setAviso('Link copiado.')
    } catch {
      campo.current?.select()
      setAviso('Link selecionado. Use o comando de copiar do navegador.')
    }
  }

  return (
    <div className="form">
      <p>Quem tiver este link pode abrir e editar o grupo.</p>
      <label className="field">
        Link do grupo
        <input ref={campo} value={window.location.href} readOnly onFocus={(event) => event.currentTarget.select()} />
      </label>
      <div className="form-actions">
        <button type="button" className="button button-primary" onClick={copiar}>Copiar link</button>
      </div>
      <p className="form-hint" role="status">{aviso}</p>
    </div>
  )
}

function ItemList({ itens, nome }: { itens: Item[]; nome: (id: number) => string }) {
  return (
    <ul className="detail-items">
      {itens.map((item, indice) => (
        <li key={indice}>
          <div className="detail-row">
            <span>{item.nome}</span>
            {item.valor !== null && <span className="money">{moeda(item.valor)}</span>}
          </div>
          {item.consumidores.length > 0 && <small>{item.consumidores.map(nome).join(', ')}</small>}
          {item.filhos.length > 0 && <ItemList itens={item.filhos} nome={nome} />}
        </li>
      ))}
    </ul>
  )
}

type Resultado<T> = { dados: T; erro?: never } | { dados?: never; erro: unknown }

export function ExpenseDetail({ despesa, grupo, onEdit }: {
  despesa: Despesa
  grupo: Grupo
  onEdit: () => void
}) {
  const [valor, setValor] = useState<Resultado<ValorDespesa>>()
  const [parcelas, setParcelas] = useState<Resultado<Record<string, number>>>()
  const nome = (id: number) => grupo.participantes.find((pessoa) => pessoa.id === id)?.nome ?? `Pessoa ${id}`

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void api.valor(despesa.id, signal).then((dados) => setValor({ dados }), (erro) => {
      if (!signal.aborted) setValor({ erro })
    })
    void api.divisao(despesa.id, signal).then(({ parcelas }) => setParcelas({ dados: parcelas }), (erro) => {
      if (!signal.aborted) setParcelas({ erro })
    })
    return () => controller.abort()
  }, [despesa.id])

  const detalhamento = valor?.dados
  return (
    <div className="form expense-detail">
      <p className="form-hint">Pago por <strong>{nome(despesa.pagador_id)}</strong> em {dataHora(despesa.criado_em)}.</p>
      {despesa.itens.length > 0 && <section>
        <h3>Itens</h3>
        <ItemList itens={despesa.itens} nome={nome} />
      </section>}
      {detalhamento ? (
        <dl className="detail-values">
          {detalhamento.ajustes.length > 0 && <>
            <div className="detail-row"><dt>Subtotal</dt><dd className="money">{moeda(detalhamento.subtotal)}</dd></div>
            {detalhamento.ajustes.map((ajuste, indice) => (
              <div className="detail-row" key={indice}>
                <dt>{ajustes[ajuste.tipo]}</dt>
                <dd className="money">{ajuste.diferenca > 0 ? '+' : ''}{moeda(ajuste.diferenca)}</dd>
              </div>
            ))}
          </>}
          <div className="detail-row detail-total"><dt>Total</dt><dd className="money">{moeda(detalhamento.total)}</dd></div>
        </dl>
      ) : valor ? <FormError erro={valor.erro} /> : <p className="form-hint" role="status">Calculando o total…</p>}
      <section className="detail-split">
        <h3>Divisão da despesa</h3>
        <p className="form-hint">{divisoes[despesa.tipo_divisao]}</p>
        {parcelas?.dados ? (
          <dl className="detail-values">
            {grupo.participantes.filter(({ id }) => id in parcelas.dados).map(({ id, nome }) => (
              <div className="detail-row" key={id}><dt>{nome}</dt><dd className="money">{moeda(parcelas.dados[id])}</dd></div>
            ))}
          </dl>
        ) : parcelas ? <FormError erro={parcelas.erro} /> : <p className="form-hint" role="status">Calculando as parcelas…</p>}
      </section>
      <div className="form-actions"><button type="button" className="button button-primary" onClick={onEdit}>Editar despesa</button></div>
    </div>
  )
}

function NotificationList({ pessoa }: { pessoa: number }) {
  const [lista, setLista] = useState<Notificacao[]>()
  const [erro, setErro] = useState<unknown>(null)
  const [tentativa, setTentativa] = useState(0)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void api.avisos(pessoa, controller.signal).then(setLista, (erro) => {
      if (!controller.signal.aborted) setErro(erro)
    })
    return () => controller.abort()
  }, [pessoa, tentativa])

  async function marcar(aviso: Notificacao) {
    setOcupado(true)
    setErro(null)
    try {
      const atualizado = await api.marcarAviso(aviso.id, !aviso.lida)
      setLista((atual) => atual?.map((item) => item.id === atualizado.id ? atualizado : item))
    } catch (falha) {
      setErro(falha)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <>
      <FormError erro={erro} />
      {!lista && (erro ? <button type="button" className="text-button" onClick={() => {
        setErro(null)
        setTentativa(tentativa + 1)
      }}>Tentar novamente</button> : <p className="form-hint" role="status">Carregando avisos…</p>)}
      {lista?.length === 0 && <p className="form-hint">Nenhum aviso para esta pessoa.</p>}
      {lista && lista.length > 0 && (
        <ul className="activity-list">
          {lista.map((aviso) => (
            <li key={aviso.id}>
              <span>{aviso.mensagem}{!aviso.lida && <span className="activity-tag">Não lido</span>}</span>
              <time dateTime={aviso.criado_em}>{dataHora(aviso.criado_em)}</time>
              <button type="button" disabled={ocupado} className="text-button" onClick={() => void marcar(aviso)}>
                {aviso.lida ? 'Marcar como não lido' : 'Marcar como lido'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

export function Notifications({ grupo }: { grupo: Grupo }) {
  const [pessoa, setPessoa] = useState(grupo.participantes[0]?.id ?? 0)
  if (!pessoa) return <p className="form-hint">Adicione uma pessoa ao grupo para acompanhar os avisos.</p>

  return (
    <div className="form">
      <label className="field">
        Avisos de
        <select value={pessoa} onChange={(event) => setPessoa(Number(event.target.value))}>
          {grupo.participantes.map(({ id, nome }) => <option value={id} key={id}>{nome}</option>)}
        </select>
      </label>
      <NotificationList key={pessoa} pessoa={pessoa} />
    </div>
  )
}
