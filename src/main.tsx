import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './i18n' // init react-i18next (ja⇄en) before <App/> mounts
import App from './App.tsx'
import { TooltipProvider } from '@/components/ui/tooltip'
import { BAR_TOOLTIP_DELAY } from './components/bar-button'
import { guardBrowserCommands } from './components/browser-guard'
import { runningInTauri } from './ipc/commands'

// Apply the saved theme to <html> BEFORE first paint so light/modern users don't flash the dark palette.
const savedTheme = (() => { try { return localStorage.getItem('slidecraft_theme') } catch { return null } })()
document.documentElement.setAttribute('data-theme', savedTheme === 'light' || savedTheme === 'modern' ? savedTheme : 'dark')

// The window's own reload and print must not reach the documents (a developer still reloads with F5).
if (runningInTauri() && !import.meta.env.DEV) guardBrowserCommands()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* #724: one Tooltip provider for the whole app (top bar + the draft dialog's 🎨) → the same delay everywhere. */}
    <TooltipProvider delay={BAR_TOOLTIP_DELAY}>
      <App />
    </TooltipProvider>
  </StrictMode>,
)
