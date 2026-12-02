import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ErroApi } from './api'
import type { Grupo } from './api'
import { erroLegivel } from './contas'

export function Modal({ titulo, onClose, children, ocupado = false }: {
  titulo: string
  onClose: () => void
  children: ReactNode
  ocupado?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog ref={dialog} aria-labelledby="modal-titulo" onClose={onClose} onCancel={(event) => {
      if (ocupado) event.preventDefault()
    }}>
      <div className="modal-heading">
        <h2 id="modal-titulo">{titulo}</h2>
        <button type="button" className="icon-button" aria-label="Fechar" disabled={ocupado} onClick={() => dialog.current?.close()}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function FormError({ erro }: { erro: unknown }) {
  if (!erro) return null
  const detalhes = erro instanceof ErroApi ? erro.detalhes : []
  return (
    <div className="form-error" role="alert">
      {detalhes.length ? (
        <ul>{detalhes.map((detalhe, indice) => <li key={indice}>{detalhe}</li>)}</ul>
      ) : <p>{typeof erro === 'string' ? erro : erroLegivel(erro)}</p>}
    </div>
  )
}

export function GroupForm({ onSave, ocupado, erro }: {
  onSave: (nome: string, pessoas: string[]) => void
  ocupado: boolean
  erro: unknown
}) {
  const [campos, setCampos] = useState([1, 2])
  const proximoCampo = useRef(3)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const dados = new FormData(event.currentTarget)
    onSave(String(dados.get('nome') ?? '').trim(), dados.getAll('pessoa').map((pessoa) => String(pessoa).trim()))
  }

  return (
    <form onSubmit={submit} aria-busy={ocupado}>
      <fieldset className="form" disabled={ocupado}>
        <label className="field">
          Nome do grupo
          <input name="nome" maxLength={100} placeholder="Ex.: Viagem a Porto" required autoFocus />
        </label>
        <fieldset>
          <legend>Quem vai dividir as despesas?</legend>
          {campos.map((campo, indice) => (
            <div className="person-field" key={campo}>
              <input name="pessoa" aria-label={`Nome da pessoa ${indice + 1}`} placeholder={`Pessoa ${indice + 1}`} maxLength={100} required />
              {campos.length > 1 && (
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
        <FormError erro={erro} />
        <div className="form-actions">
          <button type="submit" className="button button-primary">{ocupado ? 'Criando…' : 'Criar grupo'}</button>
        </div>
      </fieldset>
    </form>
  )
}

export function PersonForm({ onSave, ocupado, erro, comDespesas }: {
  onSave: (nome: string) => void
  ocupado: boolean
  erro: unknown
  comDespesas: boolean
}) {
  return (
    <form className="person-form" onSubmit={(event) => {
      event.preventDefault()
      const dados = new FormData(event.currentTarget)
      onSave(String(dados.get('nome') ?? '').trim())
    }} aria-busy={ocupado}>
      <fieldset className="form" disabled={ocupado}>
        <label className="field">
          Nome da pessoa
          <input name="nome" maxLength={100} required />
        </label>
        {comDespesas && <p className="form-hint">A nova pessoa entra nas divisões em partes iguais já registradas, inclusive nas que têm exclusões.</p>}
        <FormError erro={erro} />
        <div className="form-actions">
          <button className="button button-primary" type="submit">{ocupado ? 'Adicionando…' : 'Adicionar pessoa'}</button>
        </div>
      </fieldset>
    </form>
  )
}

export function ImportForm({ grupo, onSave, ocupado, erro }: {
  grupo: Grupo
  onSave: (dados: FormData) => void
  ocupado: boolean
  erro: unknown
}) {
  const [formato, setFormato] = useState<'csv_banco' | 'planilha_generica'>('csv_banco')
  const banco = formato === 'csv_banco'

  return (
    <form onSubmit={(event) => {
      event.preventDefault()
      onSave(new FormData(event.currentTarget))
    }} aria-busy={ocupado}>
      <fieldset className="form" disabled={ocupado}>
        <label className="field">
          Formato
          <select name="formato" value={formato} onChange={(event) => setFormato(event.target.value as typeof formato)}>
            <option value="csv_banco">CSV de extrato bancário</option>
            <option value="planilha_generica">Planilha CSV ou TSV</option>
          </select>
        </label>
        <p className="form-hint">
          Colunas esperadas: <code>{banco ? 'data;descricao;valor' : 'descricao;valor;pagador'}</code>.
          {!banco && ' Use os nomes das pessoas como aparecem no grupo.'}
          {' Cada linha será dividida igualmente entre todas as pessoas.'}
        </p>
        {banco && <label className="field">
          Quem pagou as despesas?
          <select name="pagador_id" defaultValue="" required>
            <option value="" disabled>Selecione</option>
            {grupo.participantes.map(({ id, nome }) => <option value={id} key={id}>{nome}</option>)}
          </select>
        </label>}
        <label className="field">
          Arquivo
          <input key={formato} type="file" name="arquivo" accept={banco ? '.csv' : '.csv,.tsv'} required />
        </label>
        <FormError erro={erro} />
        <div className="form-actions">
          <button className="button button-primary" type="submit">{ocupado ? 'Importando…' : 'Importar despesas'}</button>
        </div>
      </fieldset>
    </form>
  )
}
