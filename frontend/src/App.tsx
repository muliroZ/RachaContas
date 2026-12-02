import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api } from './api'
import { dadosDaPrevia, enderecoDoGrupo, gruposRecentes, idDoGrupo, lembrarGrupo } from './contas'
import { FormError, GroupForm, Modal } from './Dialogs'
import { GroupPage } from './GroupPage'
import './styles.css'

function Home({ abrirCriacao, grupoInvalido }: { abrirCriacao: () => void; grupoInvalido: boolean }) {
  const [erro, setErro] = useState(grupoInvalido ? 'O endereço informado não contém um número de grupo válido.' : '')
  const [recentes] = useState(gruposRecentes)
  const [previa] = useState(dadosDaPrevia)

  function abrir(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const texto = String(new FormData(event.currentTarget).get('grupo') ?? '').trim()
    let id = idDoGrupo(texto)
    if (id === null) {
      try {
        const link = new URL(texto, window.location.href)
        if (link.origin === window.location.origin && link.pathname === window.location.pathname) {
          id = idDoGrupo(link.searchParams.get('grupo') ?? '')
        }
      } catch {
        // O campo aceita um link desta instalação ou um número.
      }
    }

    if (id === null) {
      setErro('Cole um link desta instalação ou digite o número do grupo.')
      return
    }
    window.location.assign(enderecoDoGrupo(id))
  }

  function baixarPrevia() {
    if (!previa) return
    const url = URL.createObjectURL(new Blob([previa], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'rachacontas-previa.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <main className="shell main home">
      <section className="group-summary welcome" aria-labelledby="inicio-titulo">
        <div className="group-info">
          <h1 id="inicio-titulo">Rache as contas do grupo</h1>
          <p className="welcome-copy">Registre as despesas e veja quem precisa pagar a quem.</p>
          <button className="button welcome-button" type="button" onClick={abrirCriacao}>
            <span className="plus" aria-hidden="true">+</span> Criar grupo
          </button>
        </div>
        <div className="group-total welcome-open">
          <form className="form" onSubmit={abrir}>
            <h2>Abrir grupo</h2>
            <label className="field">
              Link ou número do grupo
              <input name="grupo" placeholder="Ex.: 12" autoComplete="off" required />
            </label>
            <FormError erro={erro} />
            <button className="button welcome-button" type="submit">Abrir grupo</button>
          </form>
        </div>
      </section>
      {recentes.length > 0 && <section className="recent-groups" aria-labelledby="recentes-titulo">
        <h2 id="recentes-titulo">Grupos recentes</h2>
        <ul>
          {recentes.map(({ id, nome }) => (
            <li key={id}>
              <a className="recent-group" href={enderecoDoGrupo(id)}><strong>{nome}</strong><span className="chevron" aria-hidden="true" /></a>
            </li>
          ))}
        </ul>
      </section>}
      {previa && <footer className="site-footer legacy-footer">
        <button className="text-button" type="button" onClick={baixarPrevia}>Baixar dados da prévia local</button>
      </footer>}
    </main>
  )
}

function App() {
  const [criando, setCriando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<unknown>(null)
  const gravando = useRef(false)
  const parametro = new URLSearchParams(window.location.search).get('grupo')
  const grupo = parametro === null ? null : idDoGrupo(parametro)

  function abrirCriacao() {
    if (gravando.current) return
    setErro(null)
    setCriando(true)
  }

  async function criarGrupo(nome: string, pessoas: string[]) {
    if (gravando.current) return
    if (!nome || pessoas.some((pessoa) => !pessoa)) {
      setErro('Informe o nome do grupo e de cada pessoa.')
      return
    }

    gravando.current = true
    setOcupado(true)
    setErro(null)
    try {
      const grupo = await api.criarGrupo(nome, pessoas)
      lembrarGrupo(grupo)
      window.location.assign(enderecoDoGrupo(grupo.id))
    } catch (falha) {
      setErro(falha)
      gravando.current = false
      setOcupado(false)
    }
  }

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <a className="wordmark" href="?" aria-label="RachaContas, início"><span className="brand-mark" aria-hidden="true" />Racha<span>Contas</span></a>
          {grupo !== null && <div className="header-actions">
            <a className="header-link" href="?">Grupos</a>
            <button type="button" className="button button-outline" onClick={abrirCriacao}>
              <span className="plus" aria-hidden="true">+</span> Criar grupo
            </button>
          </div>}
        </div>
      </header>

      {grupo === null ? <Home abrirCriacao={abrirCriacao} grupoInvalido={parametro !== null} /> : <GroupPage id={grupo} />}

      {criando && <Modal titulo="Criar grupo" ocupado={ocupado} onClose={() => setCriando(false)}>
        <GroupForm ocupado={ocupado} erro={erro} onSave={(nome, pessoas) => void criarGrupo(nome, pessoas)} />
      </Modal>}
    </>
  )
}

export default App
