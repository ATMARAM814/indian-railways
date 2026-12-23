import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// Automatically recover once if a stale lazy-loaded chunk fails after a new deployment
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  try {
    const lastReload = Number(sessionStorage.getItem('chunk_reload_at') || 0)
    if (Date.now() - lastReload > 15000) {
      sessionStorage.setItem('chunk_reload_at', String(Date.now()))
      window.location.reload()
    }
  } catch {
    window.location.reload()
  }
})

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
