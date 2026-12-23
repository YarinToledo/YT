import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { LangProvider } from './lib/i18n'
import './styles.css'
import './workspace.css'
import './living-interface.css'
import './workspace-accessibility.css'
import './board-fidelity.css'
import './appearance.css'
import './fusion.css'
import './pulse/pulse.css'
import './redesign.css'
import './redesign-shell.css'
const bar=document.createElement('div');bar.id='four';document.getElementById('root')!.before(bar)

createRoot(document.getElementById('root')!).render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>)

// Use the system font on first paint instead of blocking account requests on Google Fonts.
const font = document.querySelector<HTMLLinkElement>('#heebo')
if (font) {
  const apply = () => { font.media = 'all' }
  if (font.sheet) apply()
  else font.addEventListener('load', apply, {once:true})
}
