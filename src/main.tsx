import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'
import AtlasApp from './atlas/AtlasApp'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AtlasApp />
  </StrictMode>,
)
