import { useEffect, useState } from 'react'
import type { Contas, Despesa, Grupo, Participante, Transferencia } from './contas'
import { calcularAcerto, carregarContas, dataDespesa, moeda, proximoId, salvarContas } from './contas'
import { ExpenseForm, GroupForm, Modal } from './Dialogs'
import './styles.css'

type Dialog = { tipo: 'grupo' | 'pessoas' } | { tipo: 'despesa'; despesa?: Despesa }
type Historico = { anteriores: Despesa[][]; posteriores: Despesa[][] }

const semHistorico: Historico = { anteriores: [], posteriores: [] }

function Avatar({ pessoa }: { pessoa: Participante }) {
  const letra = Array.from(pessoa.nome)[0].toLocaleUpperCase('pt-BR')
  return <span className="avatar" data-tone={(pessoa.id - 1) % 3} aria-hidden="true">{letra}</span>
}

function Receipt({ transferencias, nome }: { transferencias: Transferencia[]; nome: (id: number) => string }) {
  const total = transferencias.reduce((soma, { valor }) => soma + valor, 0)

  return (
    <aside className="receipt" aria-labelledby="acerto-titulo">
      <div className="receipt-heading">
        <h2 id="acerto-titulo">Acerto do grupo</h2>
        <p>Quem paga a quem</p>
      </div>
      {transferencias.length ? (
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
    </aside>
  )
}

function App() {
  const [contas, setContas] = useState(carregarContas)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [historico, setHistorico] = useState<Record<number, Historico>>({})
  const [aviso, setAviso] = useState<{ texto: string; erro?: boolean } | null>(null)
  const grupo = contas.grupos.find(({ id }) => id === contas.grupoAtual) ?? contas.grupos[0]
  const { total, transferencias } = calcularAcerto(grupo)
  const operacoes = historico[grupo.id] ?? semHistorico
  const nome = (id: number) => grupo.participantes.find((pessoa) => pessoa.id === id)?.nome ?? 'Participante'

  useEffect(() => {
    if (!aviso) return
    const tempo = window.setTimeout(() => setAviso(null), 4800)
    return () => window.clearTimeout(tempo)
  }, [aviso])

  function persistir(proximasContas: Contas) {
    try {
      salvarContas(proximasContas)
      setContas(proximasContas)
      return null
    } catch {
      return 'Não foi possível salvar no navegador. Libere espaço ou verifique as permissões de armazenamento.'
    }
  }

  function criarGrupo(nome: string, pessoas: string[]) {
    const novo: Grupo = {
      id: proximoId(contas.grupos),
      nome,
      participantes: pessoas.map((nome, indice) => ({ id: indice + 1, nome })),
      despesas: [],
    }
    const erro = persistir({ grupos: [...contas.grupos, novo], grupoAtual: novo.id })
    if (!erro) setAviso({ texto: 'Grupo criado.' })
    return erro
  }

  function gravarDespesas(despesas: Despesa[], novoHistorico: Historico, mensagem: string) {
    const proximasContas = {
      ...contas,
      grupos: contas.grupos.map((item) => item.id === grupo.id ? { ...item, despesas } : item),
    }
    const erro = persistir(proximasContas)
    if (!erro) {
      setHistorico({ ...historico, [grupo.id]: novoHistorico })
      setAviso({ texto: mensagem })
    }
    return erro
  }

  function alterarDespesas(despesas: Despesa[], mensagem: string) {
    return gravarDespesas(despesas, { anteriores: [...operacoes.anteriores, grupo.despesas], posteriores: [] }, mensagem)
  }

  function reaplicar(acao: 'desfazer' | 'refazer') {
    const { anteriores, posteriores } = operacoes
    const desfazer = acao === 'desfazer'
    const despesas = (desfazer ? anteriores : posteriores).at(-1)
    if (!despesas) return

    const novoHistorico = desfazer
      ? { anteriores: anteriores.slice(0, -1), posteriores: [...posteriores, grupo.despesas] }
      : { anteriores: [...anteriores, grupo.despesas], posteriores: posteriores.slice(0, -1) }
    const erro = gravarDespesas(despesas, novoHistorico, desfazer ? 'Alteração desfeita.' : 'Alteração refeita.')
    if (erro) setAviso({ texto: erro, erro: true })
  }

  function salvarDespesa(dados: Omit<Despesa, 'id' | 'criado_em'>, atual?: Despesa) {
    if (atual) {
      return alterarDespesas(grupo.despesas.map((despesa) => despesa.id === atual.id ? { ...atual, ...dados } : despesa), 'Despesa atualizada.')
    }
    const nova = { ...dados, id: proximoId(grupo.despesas), criado_em: new Date().toISOString() }
    return alterarDespesas([...grupo.despesas, nova], 'Despesa adicionada.')
  }

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <div className="wordmark"><span className="brand-mark" aria-hidden="true" />Racha<span>Contas</span></div>
          <div className="header-actions">
            {contas.grupos.length > 1 && <label className="group-picker">
              <span className="sr-only">Trocar de grupo</span>
              <select value={grupo.id} onChange={(event) => {
                const erro = persistir({ ...contas, grupoAtual: Number(event.target.value) })
                setAviso(erro ? { texto: erro, erro: true } : null)
              }}>
                {contas.grupos.map(({ id, nome, exemplo }) => <option key={id} value={id}>{exemplo ? 'Grupo de exemplo' : nome}</option>)}
              </select>
            </label>}
            <button className="button button-outline" onClick={() => setDialog({ tipo: 'grupo' })}>
              <span className="plus" aria-hidden="true">+</span> Criar grupo
            </button>
          </div>
        </div>
      </header>

      <main className="shell main">
        <section className="group-summary" aria-labelledby="grupo-titulo">
          <div className="group-info">
            {grupo.exemplo && <span className="example-label">Grupo de exemplo</span>}
            <h1 id="grupo-titulo">{grupo.nome}</h1>
            <button className="member-button" onClick={() => setDialog({ tipo: 'pessoas' })}>
              <span className="avatars" aria-hidden="true">{grupo.participantes.slice(0, 3).map((pessoa) => <Avatar key={pessoa.id} pessoa={pessoa} />)}</span>
              <span>{grupo.participantes.length} pessoas</span><span className="chevron" aria-hidden="true" />
            </button>
          </div>
          <div className="group-total">
            <span>Total das despesas</span>
            <strong className="money">{moeda(total)}</strong>
            <span>{grupo.despesas.length} {grupo.despesas.length === 1 ? 'lançamento' : 'lançamentos'}</span>
          </div>
        </section>

        <div className="workspace">
          <section className="ledger" aria-labelledby="despesas-titulo">
            <div className="ledger-heading">
              <h2 id="despesas-titulo">Despesas</h2>
              <button className="button button-primary" onClick={() => setDialog({ tipo: 'despesa' })}>
                <span className="plus" aria-hidden="true">+</span> Nova despesa
              </button>
            </div>

            {grupo.despesas.length ? (
              <div className="expense-list">
                <div className="expense-columns expense-header" aria-hidden="true"><span>Data</span><span>Descrição</span><span>Valor</span><span /></div>
                <ul aria-label="Despesas do grupo">
                  {[...grupo.despesas].reverse().map((despesa) => (
                    <li key={despesa.id}>
                      <button className="expense-columns expense-row" onClick={() => setDialog({ tipo: 'despesa', despesa })}>
                        <time dateTime={despesa.criado_em}>{dataDespesa(despesa.criado_em)}</time>
                        <span className="expense-description"><strong>{despesa.descricao}</strong><small>Pago por {nome(despesa.pagador_id)}</small></span>
                        <span className="money">{moeda(despesa.valor)}</span>
                        <span className="chevron" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="ledger-empty"><strong>Nenhuma despesa por aqui.</strong><p>Adicione a primeira para calcular o acerto do grupo.</p></div>
            )}

            {(operacoes.anteriores.length > 0 || operacoes.posteriores.length > 0) && <div className="history-actions">
              <button className="text-button" disabled={!operacoes.anteriores.length} onClick={() => reaplicar('desfazer')}><span aria-hidden="true">↶</span> Desfazer</button>
              <button className="text-button" disabled={!operacoes.posteriores.length} onClick={() => reaplicar('refazer')}><span aria-hidden="true">↷</span> Refazer</button>
            </div>}
          </section>

          <Receipt transferencias={transferencias} nome={nome} />
        </div>
      </main>

      <footer className="shell site-footer">Dados salvos neste navegador.</footer>

      <div className="notices" role="status">{aviso && <p className={aviso.erro ? 'notice-error' : ''}>{aviso.texto}</p>}</div>

      {dialog?.tipo === 'grupo' && <Modal titulo="Criar grupo" onClose={() => setDialog(null)}><GroupForm onSave={criarGrupo} /></Modal>}
      {dialog?.tipo === 'pessoas' && <Modal titulo="Pessoas do grupo" onClose={() => setDialog(null)}>
        <ul className="member-list">{grupo.participantes.map((pessoa) => <li key={pessoa.id}><Avatar pessoa={pessoa} />{pessoa.nome}</li>)}</ul>
      </Modal>}
      {dialog?.tipo === 'despesa' && <Modal titulo={dialog.despesa ? 'Editar despesa' : 'Nova despesa'} onClose={() => setDialog(null)}>
        <ExpenseForm grupo={grupo} despesa={dialog.despesa} onSave={(dados) => salvarDespesa(dados, dialog.despesa)} onDelete={() => alterarDespesas(grupo.despesas.filter(({ id }) => id !== dialog.despesa?.id), 'Despesa excluída.')} />
      </Modal>}
    </>
  )
}

export default App
