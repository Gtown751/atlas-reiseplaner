import { Component, StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import App from './app/App.tsx'
import { BackupButtons } from './app/overlays.tsx'

// Letztes Netz: statt weißer Seite ein Weg zurück und die Daten zum Mitnehmen
class Safe extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false }
  static getDerivedStateFromError() {
    return { bad: true }
  }
  render() {
    if (!this.state.bad) return this.props.children
    return (
      <main className="min-h-dvh bg-white p-6 flex flex-col gap-4 max-w-lg mx-auto justify-center">
        <h1 className="font-display text-2xl font-bold">ATLAS ist hängen geblieben</h1>
        <p className="text-ink-soft">Deine Orte sind noch da. Lade ATLAS neu. Passiert es wieder, speichere eine Sicherung.</p>
        <button type="button" className="min-h-12 rounded-full bg-teal text-white font-semibold" onClick={() => { history.replaceState(null, '', location.pathname); location.reload() }}>Neu laden</button>
        <BackupButtons />
      </main>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Safe>
      <App />
    </Safe>
  </StrictMode>,
)
