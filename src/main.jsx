import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, matchRoutes } from 'react-router-dom'
import '@fontsource-variable/manrope/wght.css'
import '@fontsource-variable/bricolage-grotesque/wght.css'
import App from './App.jsx'
import { routes } from './routes.js'
import './index.css'

const container = document.getElementById('root')
const app = (
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
)

// Prerendered pages are hydrated, not re-rendered: the HTML the visitor already
// sees is kept. The current page's chunk is loaded first so hydration never
// meets a suspended lazy route, and hydration runs as a transition so React
// works in short slices instead of one long task that freezes the page.
const trim = (p) => p.replace(/\/+$/, '') || '/'
const prerenderedFor = container.dataset.path

if (container.hasChildNodes() && prerenderedFor && trim(prerenderedFor) === trim(window.location.pathname)) {
  const match = matchRoutes(routes, window.location.pathname)?.[0]?.route
  Promise.resolve(match?.load?.()).finally(() => React.startTransition(() => ReactDOM.hydrateRoot(container, app)))
} else {
  container.textContent = ''
  ReactDOM.createRoot(container).render(app)
}
