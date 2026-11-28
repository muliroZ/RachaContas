import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { lerCentavos, moeda } from './contas'
import type { Despesa, Grupo } from './contas'

type SubmitResult = string | null
type ExpenseValues = Omit<Despesa, 'id' | 'criado_em'>

export function Modal({ titulo, onClose, children }: {
  titulo: string
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog ref={dialog} aria-labelledby="modal-titulo" onClose={onClose}>
      <div className="modal-heading">
        <h2 id="modal-titulo">{titulo}</h2>
        <button type="button" className="icon-button" aria-label="Fechar" onClick={() => dialog.current?.close()}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function GroupForm({ onSave }: { onSave: (nome: string, pessoas: string[]) => SubmitResult }) {
  const [campos, setCampos] = useState([1, 2])
  const proximoCampo = useRef(3)
  const [erro, setErro] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const dados = new FormData(form)
    const nome = String(dados.get('nome') ?? '').trim()
    const pessoas = dados.getAll('pessoa').map((pessoa) => String(pessoa).trim()).filter(Boolean)

    if (!nome || pessoas.length !== campos.length) {
      setErro('Preencha o nome do grupo e o de cada pessoa.')
      return
    }

    const falha = onSave(nome, pessoas)
    if (falha) setErro(falha)
    else form.closest('dialog')?.close()
  }

  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        Nome do grupo
        <input name="nome" maxLength={100} placeholder="Ex.: Viagem a Porto" required autoFocus />
      </label>
      <fieldset>
        <legend>Quem vai dividir as despesas?</legend>
        {campos.map((campo, indice) => (
          <div className="person-field" key={campo}>
            <input name="pessoa" aria-label={`Nome da pessoa ${indice + 1}`} placeholder={`Pessoa ${indice + 1}`} maxLength={100} required />
            {campos.length > 2 && (
              <button type="button" className="icon-button" aria-label={`Remover pessoa ${indice + 1}`} onClick={() => setCampos(campos.filter((id) => id !== campo))}>
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
        ))}
        <button type="button" className="text-button" onClick={() => setCampos([...campos, proximoCampo.current++])}>
          <span aria-hidden="true">+</span> Adicionar pessoa
        </button>
      </fieldset>
      {erro && <p className="form-error" role="alert">{erro}</p>}
      <div className="form-actions">
        <button type="submit" className="button button-primary">Criar grupo</button>
      </div>
    </form>
  )
}

export function ExpenseForm({ grupo, despesa, onSave, onDelete }: {
  grupo: Grupo
  despesa?: Despesa
  onSave: (dados: ExpenseValues) => SubmitResult
  onDelete: () => SubmitResult
}) {
  const [parcial, setParcial] = useState(Boolean(despesa?.excluidos.length))
  const [confirmando, setConfirmando] = useState(false)
  const [erro, setErro] = useState('')
  const excluir = useRef<HTMLButtonElement>(null)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const dados = new FormData(form)
    const descricao = String(dados.get('descricao') ?? '').trim()
    const valor = lerCentavos(String(dados.get('valor') ?? ''))
    const pagador_id = Number(dados.get('pagador'))
    const incluidos = dados.getAll('incluido').map(Number)

    if (!descricao || !valor || !pagador_id || (parcial && !incluidos.length)) {
      setErro(!descricao ? 'Preencha a descrição da despesa.'
        : !valor ? 'Informe um valor maior que zero, no formato 45,90.'
        : !pagador_id ? 'Selecione quem pagou.'
        : 'Selecione pelo menos uma pessoa para dividir a despesa.')
      return
    }

    const excluidos = parcial ? grupo.participantes.filter(({ id }) => !incluidos.includes(id)).map(({ id }) => id) : []
    const falha = onSave({ descricao, valor, pagador_id, excluidos })
    if (falha) setErro(falha)
    else form.closest('dialog')?.close()
  }

  return (
    <>
      <form className="form" onSubmit={submit} hidden={confirmando}>
        <label className="field">
          Descrição
          <input name="descricao" defaultValue={despesa?.descricao} maxLength={200} placeholder="Ex.: Almoço na praia" required autoFocus />
        </label>
        <div className="field-pair">
          <div className="field">
            <label htmlFor="despesa-valor">Valor</label>
            <span className="input-money"><span aria-hidden="true">R$</span><input id="despesa-valor" name="valor" inputMode="decimal" maxLength={14} defaultValue={despesa ? moeda(despesa.valor).replace(/^R\$\s*/, '') : ''} placeholder="0,00" required /></span>
          </div>
          <label className="field">
            Quem pagou?
            <select name="pagador" defaultValue={despesa?.pagador_id ?? ''} required>
              <option value="" disabled>Selecione</option>
              {grupo.participantes.map(({ id, nome }) => <option key={id} value={id}>{nome}</option>)}
            </select>
          </label>
        </div>
        <label className="field">
          Dividir igualmente entre
          <select value={parcial ? 'algumas' : 'todas'} onChange={(event) => setParcial(event.target.value === 'algumas')}>
            <option value="todas">Todas as pessoas</option>
            <option value="algumas">Pessoas selecionadas</option>
          </select>
        </label>
        {parcial && (
          <fieldset className="checklist">
            <legend>Quem entra na divisão?</legend>
            {grupo.participantes.map(({ id, nome }) => (
              <label key={id}><input name="incluido" type="checkbox" value={id} defaultChecked={!despesa?.excluidos.includes(id)} />{nome}</label>
            ))}
          </fieldset>
        )}
        {erro && <p className="form-error" role="alert">{erro}</p>}
        <div className={`form-actions${despesa ? ' form-actions-pair' : ''}`}>
          {despesa && <button ref={excluir} type="button" className="text-button text-danger" onClick={() => { setConfirmando(true); setErro('') }}>Excluir despesa</button>}
          <button type="submit" className="button button-primary">{despesa ? 'Salvar alterações' : 'Adicionar despesa'}</button>
        </div>
      </form>
      {confirmando && <div className="form">
        <p>Excluir <strong>{despesa?.descricao}</strong>? O acerto será recalculado.</p>
        {erro && <p className="form-error" role="alert">{erro}</p>}
        <div className="form-actions form-actions-pair">
          <button type="button" className="button button-outline" ref={(button) => button?.focus()} onClick={() => {
            setConfirmando(false)
            setErro('')
            requestAnimationFrame(() => excluir.current?.focus())
          }}>Voltar</button>
          <button type="button" className="button button-danger" onClick={(event) => {
            const falha = onDelete()
            if (falha) setErro(falha)
            else event.currentTarget.closest('dialog')?.close()
          }}>Excluir despesa</button>
        </div>
      </div>}
    </>
  )
}
