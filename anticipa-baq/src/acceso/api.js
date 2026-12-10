// Conexión con el puente local (qvac/puente.js): inicio de sesión, suscripciones y notificaciones.
// La base de datos (SQLite) y las claves viven en el puente, nunca en el navegador.
// En desarrollo (npm run dev, puerto 5173) el puente está en localhost:8787.
// Publicado (Render o el propio puente) la página y el puente comparten dirección.
export const PUENTE = import.meta.env.VITE_PUENTE ?? (['5173', '4173'].includes(window.location.port) ? 'http://localhost:8787' : '')
const CLAVE_SESION = 'anticipa_sesion'

export function leerSesion() {
  try { return JSON.parse(sessionStorage.getItem(CLAVE_SESION)) } catch { return null }
}
export function guardarSesion(s) {
  try { s ? sessionStorage.setItem(CLAVE_SESION, JSON.stringify(s)) : sessionStorage.removeItem(CLAVE_SESION) } catch { /* sin almacenamiento */ }
}

async function pedir(ruta, { metodo = 'GET', datos, token } = {}) {
  let r
  try {
    r = await fetch(`${PUENTE}${ruta}`, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: datos ? JSON.stringify(datos) : undefined,
      signal: AbortSignal.timeout(10000),
    })
  } catch {
    throw new Error('No hay conexión con el puente. Prenda el puente (npm run puente en la carpeta qvac).')
  }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`)
  return j
}

export const iniciarSesion = (usuario, clave) => pedir('/login', { metodo: 'POST', datos: { usuario, clave } })
export const cerrarSesion = (token) => pedir('/logout', { metodo: 'POST', token }).catch(() => {})
export const verificarSesion = (token) => pedir('/sesion', { token })
export const suscribir = (datos) => pedir('/suscribir', { metodo: 'POST', datos })
export const mensajesCiudadano = (id) => pedir(`/alertas/ciudadano?suscripcion=${id}`)
export const bandeja = (token) => pedir('/notificaciones', { token })
export const enviarAlerta = (token, datos) => pedir('/alertas/enviar', { metodo: 'POST', datos, token })
