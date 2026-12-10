import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import Acceso from './acceso/Acceso.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Acceso>
      {(sesion, salir) => <App key={sesion.rol} sesion={sesion} onSalir={salir} />}
    </Acceso>
  </StrictMode>,
)
