import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { LangProvider } from './lib/i18n'
import './styles.css'
import './workspace.css'
import './living-interface.css'
import './workspace-accessibility.css'
import './board-fidelity.css'
import './redesign.css'
import './redesign-shell.css'

createRoot(document.getElementById('root')!).render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>)
