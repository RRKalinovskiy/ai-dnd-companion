import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import './styles/tokens.css'
import './styles/global.css'
import Root from './Root'

const rootElement = document.getElementById('root')

if (rootElement === null) {
  throw new Error('Render root #root is missing from index.html.')
}

createRoot(rootElement).render(
  <StrictMode>
    <Root />
  </StrictMode>
)
