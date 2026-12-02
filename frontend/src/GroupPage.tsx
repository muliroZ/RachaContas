import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import type { Despesa, Fechamento, Grupo, Participante, Registro } from './api'
import { dataDespesa, erroLegivel, lembrarGrupo, moeda } from './contas'
import { FormError, ImportForm, Modal, PersonForm } from './Dialogs'
import { ExpenseForm } from './ExpenseForm'
import { ExpenseDetail, HistoryList, Notifications, ShareGroup } from './GroupDialogs'

type Dialog =
  | { tipo: 'pessoas' | 'compartilhar' | 'avisos' | 'importar' | 'historico' }
  | { tipo: 'detalhes'; despesa: Despesa }
  | { tipo: 'despesa'; despesa?: Despesa }

type Extrato = {
  grupo: Grupo
  despesas: Despesa[]
  historico: Registro[]
  fechamento: Fechamento | null
  erroFechamento?: unknown
}

type Estado = { dados: Extrato; erro?: never } | { dados?: never; erro: unknown }

async function buscarExtrato(id: number, signal?: AbortSignal): Promise<Extrato> {
  const [grupo, despesas, historico, acerto] = await Promise.all([
    api.grupo(id, signal),
    api.despesas(id, signal),
    api.historico(id, signal),
    api.fechamento(id, signal).then(
      (fechamento) => ({ fechamento }),
      (erroFechamento: unknown) => ({ fechamento: null, erroFechamento }),
    ),
  ])
  return { grupo, despesas, historico, ...acerto }
}

function Avatar({ pessoa }: { pessoa: Participante }) {
  const letra = Array.from(pessoa.nome.trim())[0]?.toLocaleUpperCase('pt-BR') ?? '?'
  return <span className="avatar" data-tone={(pessoa.id - 1) % 3} aria-hidden="true">{letra}</span>
}

function Receipt({ fechamento, erro, grupo }: { fechamento: Fechamento | null; erro: unknown; grupo: Grupo }) {
  const transferencias = fechamento?.transferencias ?? []
  const total = transferencias.reduce((soma, { valor }) => soma + valor, 0)
  const nome = (id: number) => grupo.participantes.find((pessoa) => pessoa.id === id)?.nome ?? `Pessoa ${id}`

  return (
    <aside className="receipt" id="acerto" aria-labelledby="acerto-titulo">
      <div className="receipt-heading">
        <h2 id="acerto-titulo">Acerto do grupo</h2>
        <p>Quem paga a quem</p>
      </div>
      {erro ? <FormError erro={erro} /> : transferencias.length ? (
        <>
          <ul className="transfer-list">
            {transferencias.map(({ de, para, valor }) => (
              <li key={`${de}-${para}`}>
                <span className="transfer-people">
                  <strong>{nome(de)}</strong><span className="transfer-arrow" aria-hidden="true">→</span><span className="sr-only"> paga a </span><strong>{nome(para)}</strong>
                </span>
                <span className="money">{moeda(valor)}</span>
              </li>
            ))}
          </ul>
          <div className="receipt-total"><span>Total a transferir</span><strong className="money">{moeda(total)}</strong></div>
        </>
      ) : <p className="receipt-empty">Nenhuma transferência necessária.</p>}
      {fechamento && grupo.participantes.length > 0 && (
        <details className="receipt-balances">
          <summary>Saldos das pessoas</summary>
          <dl className="detail-values">
            {grupo.participantes.map(({ id, nome }) => {
              const saldo = fechamento.saldos[id] ?? 0
              return (
                <div className="detail-row" key={id}>
                  <dt>{nome}</dt>
                  <dd className="money">{saldo > 0 && '+'}{moeda(saldo)}</dd>
                </div>
              )
            })}
          </dl>
        </details>
      )}
    </aside>
  )
}

export function GroupPage({ id }: { id: number }) {
  const [estado, setEstado] = useState<Estado>()
  const [tentativa, setTentativa] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [aviso, setAviso] = useState('')
  const [erroAcao, setErroAcao] = useState<unknown>(null)
  const [ocupado, setOcupado] = useState(false)
  const gravando = useRef(false)
  const novaDespesa = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    void buscarExtrato(id, controller.signal).then((dados) => {
      if (controller.signal.aborted) return
      lembrarGrupo(dados.grupo)
      setEstado({ dados })
    }, (erro) => {
      if (!controller.signal.aborted) setEstado({ erro })
    })
    return () => controller.abort()
  }, [id, tentativa])

  useEffect(() => {
    if (!aviso) return
    const tempo = window.setTimeout(() => setAviso(''), 4800)
    return () => window.clearTimeout(tempo)
  }, [aviso])

  function abrirDialog(novo: Dialog | null) {
    if (gravando.current) return
    setErroAcao(null)
    setDialog(novo)
  }

  async function executar(operacao: () => Promise<string>, depois?: () => void) {
    if (gravando.current) return
    gravando.current = true
    setOcupado(true)
    setErroAcao(null)
    try {
      const mensagem = await operacao()
      setDialog(null)
      setAviso(mensagem)
      try {
        setEstado({ dados: await buscarExtrato(id) })
        if (depois) requestAnimationFrame(depois)
      } catch (erro) {
        setEstado({ erro: new Error(`${mensagem} Falha ao atualizar o extrato. ${erroLegivel(erro)}`) })
      }
    } catch (erro) {
      setErroAcao(erro)
    } finally {
      gravando.current = false
      setOcupado(false)
    }
  }

  if (!estado) return <main className="shell main"><p className="page-message" role="status">Carregando o grupo…</p></main>
  if (!estado.dados) {
    return (
      <main className="shell main">
        <section className="page-message">
          <h1>Não foi possível abrir o grupo</h1>
          <FormError erro={estado.erro} />
          <div className="item-actions">
            <button type="button" className="button button-primary" onClick={() => {
              setEstado(undefined)
              setTentativa(tentativa + 1)
            }}>Tentar novamente</button>
            <a className="button button-outline" href="?">Voltar aos grupos</a>
          </div>
        </section>
      </main>
    )
  }

  const { grupo, despesas, historico, fechamento, erroFechamento } = estado.dados
  const nome = (id: number) => grupo.participantes.find((pessoa) => pessoa.id === id)?.nome ?? `Pessoa ${id}`
  const total = despesas.some((despesa) => despesa.total === null)
    ? null : despesas.reduce((soma, despesa) => soma + (despesa.total ?? 0), 0)
  const quantidade = grupo.participantes.length
  const pessoas = `${quantidade} ${quantidade === 1 ? 'pessoa' : 'pessoas'}`
  const titulo = dialog?.tipo === 'pessoas' ? 'Pessoas do grupo'
    : dialog?.tipo === 'avisos' ? 'Avisos do grupo'
    : dialog?.tipo === 'compartilhar' ? 'Compartilhar grupo'
    : dialog?.tipo === 'importar' ? 'Importar despesas'
    : dialog?.tipo === 'historico' ? 'Histórico do grupo'
    : dialog?.tipo === 'detalhes' ? dialog.despesa.descricao
    : dialog?.tipo === 'despesa' && dialog.despesa ? 'Editar despesa' : 'Nova despesa'

  return (
    <main className="shell main">
      <section className="group-summary" aria-labelledby="grupo-titulo">
        <div className="group-info">
          <h1 id="grupo-titulo">{grupo.nome}</h1>
          <div className="group-controls">
            <button className="member-button" disabled={ocupado} onClick={() => abrirDialog({ tipo: 'pessoas' })}>
              {quantidade > 0 && <span className="avatars" aria-hidden="true">{grupo.participantes.slice(0, 3).map((pessoa) => <Avatar key={pessoa.id} pessoa={pessoa} />)}</span>}
              <span>{pessoas}</span><span className="chevron" aria-hidden="true" />
            </button>
            <button className="share-button" aria-label="Compartilhar grupo" disabled={ocupado} onClick={() => abrirDialog({ tipo: 'compartilhar' })}>Compartilhar</button>
          </div>
        </div>
        <div className="group-total">
          <span>Total das despesas</span>
          <strong className={total === null ? 'unavailable-total' : 'money'}>{total === null ? 'Indisponível' : moeda(total)}</strong>
          <span>{despesas.length} {despesas.length === 1 ? 'lançamento' : 'lançamentos'}</span>
        </div>
      </section>

      <div className="workspace">
        <section className="ledger" aria-labelledby="despesas-titulo" aria-busy={ocupado}>
          <div className="ledger-heading">
            <h2 id="despesas-titulo">Despesas</h2>
            <div className="ledger-primary-actions">
              <button className="button button-outline" disabled={ocupado || !quantidade} onClick={() => abrirDialog({ tipo: 'importar' })}>Importar</button>
              <button className="button button-primary" ref={novaDespesa} disabled={ocupado || !quantidade} onClick={() => abrirDialog({ tipo: 'despesa' })}>
                <span className="plus" aria-hidden="true">+</span> Nova despesa
              </button>
            </div>
          </div>

          {despesas.length ? (
            <div className="expense-list">
              <div className="expense-columns expense-header" aria-hidden="true"><span>Data</span><span>Descrição</span><span>Valor</span><span /></div>
              <ul aria-label="Despesas do grupo">
                {[...despesas].reverse().map((despesa) => (
                  <li key={despesa.id}>
                    <button className="expense-columns expense-row" disabled={ocupado} onClick={() => abrirDialog({ tipo: 'detalhes', despesa })}>
                      <time dateTime={despesa.criado_em}>{dataDespesa(despesa.criado_em)}</time>
                      <span className="expense-description"><strong>{despesa.descricao}</strong><small>Pago por {nome(despesa.pagador_id)}</small></span>
                      <span className="money">{despesa.total === null ? 'Indisponível' : moeda(despesa.total)}</span>
                      <span className="chevron" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="ledger-empty">
              <strong>Nenhuma despesa por aqui.</strong>
              <p>{quantidade ? 'Adicione a primeira para calcular o acerto do grupo.' : 'Adicione uma pessoa para registrar despesas.'}</p>
            </div>
          )}

          <div className="history-actions">
            {historico.length > 0 && <>
              <button className="text-button" disabled={ocupado || !historico.some(({ desfeito }) => !desfeito)} onClick={() => void executar(async () => {
                await api.reaplicar(id, 'desfazer')
                return 'Alteração desfeita.'
              })}><span aria-hidden="true">↶</span> Desfazer</button>
              <button className="text-button" disabled={ocupado || !historico.some(({ desfeito }) => desfeito)} onClick={() => void executar(async () => {
                await api.reaplicar(id, 'refazer')
                return 'Alteração refeita.'
              })}><span aria-hidden="true">↷</span> Refazer</button>
              <button className="text-button" disabled={ocupado} onClick={() => abrirDialog({ tipo: 'historico' })}>Histórico</button>
            </>}
            {quantidade > 0 && <button className="text-button" disabled={ocupado} onClick={() => abrirDialog({ tipo: 'avisos' })}>Avisos</button>}
          </div>
          {!dialog && <FormError erro={erroAcao} />}
        </section>

        <Receipt fechamento={fechamento} erro={erroFechamento} grupo={grupo} />
      </div>

      <div className="notices" role="status">{aviso && <p>{aviso}</p>}</div>

      {dialog && <Modal key={dialog.tipo} titulo={titulo} ocupado={ocupado} onClose={() => {
        setErroAcao(null)
        setDialog(null)
      }}>
        {dialog.tipo === 'pessoas' && <>
          {quantidade > 0 && <ul className="member-list">{grupo.participantes.map((pessoa) => <li key={pessoa.id}><Avatar pessoa={pessoa} />{pessoa.nome}</li>)}</ul>}
          <PersonForm onSave={(nome) => void executar(async () => {
            if (!nome) throw new Error('Informe o nome da pessoa.')
            await api.adicionarPessoa(id, nome)
            return 'Pessoa adicionada ao grupo.'
          })} comDespesas={despesas.length > 0} ocupado={ocupado} erro={erroAcao} />
        </>}
        {dialog.tipo === 'compartilhar' && <ShareGroup />}
        {dialog.tipo === 'avisos' && <Notifications grupo={grupo} />}
        {dialog.tipo === 'historico' && <HistoryList registros={historico} />}
        {dialog.tipo === 'importar' && <ImportForm grupo={grupo} ocupado={ocupado} erro={erroAcao} onSave={(dados) => void executar(async () => {
          const { total_importados: total } = await api.importar(id, dados)
          return total === 0 ? 'O arquivo não contém despesas.' : total === 1 ? '1 despesa importada.' : `${total} despesas importadas.`
        })} />}
        {dialog.tipo === 'detalhes' && <ExpenseDetail despesa={dialog.despesa} grupo={grupo} onEdit={() => abrirDialog({ tipo: 'despesa', despesa: dialog.despesa })} />}
        {dialog.tipo === 'despesa' && <ExpenseForm grupo={grupo} despesa={dialog.despesa} ocupado={ocupado} erro={erroAcao} onSave={(dados) => void executar(async () => {
          await api.salvarDespesa(id, dados, dialog.despesa?.id)
          return dialog.despesa ? 'Despesa atualizada.' : 'Despesa adicionada.'
        })} onDelete={() => {
          if (!dialog.despesa) return
          const despesaId = dialog.despesa.id
          void executar(async () => {
            await api.excluirDespesa(despesaId)
            return 'Despesa excluída.'
          }, () => novaDespesa.current?.focus())
        }} />}
      </Modal>}
    </main>
  )
}
