import { useEffect, useState } from 'react'
import { ShieldCheck, House, Shield, ArrowLeft, ArrowRight, MessageCircle, LogIn, Smartphone, Mail } from 'lucide-react'
import { iniciarSesion, suscribir, leerSesion, guardarSesion, verificarSesion, cerrarSesion } from './api'
import './Acceso.css'

// Pantallas de entrada: 1) elegir perfil · 2a) ciudadano + alertas por WhatsApp · 2b) login de funcionario.
// `children(sesion, salir)` dibuja la aplicación cuando ya hay sesión.
export default function Acceso({ children }) {
  const [sesion, setSesion] = useState(() => leerSesion())
  const [paso, setPaso] = useState('perfil')       // perfil | ciudadano | funcionario
  const [perfil, setPerfil] = useState('ciudadano')
  const [barrios, setBarrios] = useState([])

  // Una sesión de funcionario guardada se verifica con el puente (puede haber vencido).
  useEffect(() => {
    if (sesion?.rol === 'funcionario') {
      verificarSesion(sesion.token).catch(() => { guardarSesion(null); setSesion(null) })
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetch('/data/zonas_publico.json').then((r) => r.json()).then((zonas) => {
      const lista = zonas.flatMap((z) => z.barrios.split(/,\s*/).map((b) => ({ barrio: b, id_zona: z.id_zona })))
      setBarrios(lista.sort((a, b) => a.barrio.localeCompare(b.barrio, 'es')))
    }).catch(() => {})
  }, [])

  function entrar(s) { guardarSesion(s); setSesion(s) }
  function salir() {
    if (sesion?.token) cerrarSesion(sesion.token)
    guardarSesion(null); setSesion(null); setPaso('perfil')
  }

  if (sesion) return children(sesion, salir)

  return (
    <div className="acc">
      <section className="acc-izq">
        <div className="acc-logo">
          <div className="acc-ico"><ShieldCheck size={26} /></div>
          <div><b>ANTICIPA <span>BAQ</span></b><small>CENTRO DE CONTROL TERRITORIAL</small></div>
        </div>
        <div className="acc-hero">
          <h1>Prevenir es saber <span>dónde actuar</span> primero</h1>
          <p>Riesgo de inundación, deslizamiento e incendio en Barranquilla. Consulte su barrio, reciba alertas o planee la prevención.</p>
          <div className="acc-chips">
            <span><i style={{ background: '#ff405d' }} />93 viviendas críticas</span>
            <span><i style={{ background: '#00d9a3' }} />783 personas fuera de riesgo con el plan</span>
            <span><i style={{ background: '#00d9ff' }} />14 zonas monitoreadas</span>
          </div>
        </div>
        <div className="acc-pie">⚠ Prototipo experimental · Datos sintéticos del reto · Notificaciones simuladas</div>
      </section>

      <section className="acc-der">
        {paso === 'perfil' && (
          <div className="acc-card">
            <div className="acc-cab"><span /><span className="acc-paso">Paso 1 de 2</span></div>
            <h2>¿Cómo quiere ingresar?</h2>
            <p className="acc-sub">Escoja su perfil. Cada uno ve información distinta para proteger los datos de las familias.</p>
            <div className="acc-opciones">
              <button className={`acc-op ${perfil === 'ciudadano' ? 'sel' : ''}`} onClick={() => setPerfil('ciudadano')}>
                <span className="acc-op-ic"><House size={22} /></span>
                <b>Soy ciudadano</b>
                <p>Quiero conocer el riesgo de mi barrio, qué hacer en una emergencia y recibir alertas por WhatsApp, SMS o correo.</p>
                <span className="acc-tag">Consulta pública · sin cuenta</span>
              </button>
              <button className={`acc-op ${perfil === 'funcionario' ? 'sel' : ''}`} onClick={() => setPerfil('funcionario')}>
                <span className="acc-op-ic"><Shield size={22} /></span>
                <b>Soy funcionario</b>
                <p>Planeo la prevención, programo visitas y genero fichas por vivienda.</p>
                <span className="acc-tag f">Acceso con usuario y clave</span>
              </button>
            </div>
            <div className="acc-info"><b>Importante</b><p>Escoger una opción no crea ninguna cuenta. El ciudadano nunca ve datos de hogares; solo información agregada por barrio (Ley 1581 de 2012).</p></div>
            <button className="acc-btn" onClick={() => setPaso(perfil)}>Continuar <ArrowRight size={16} /></button>
            <p className="acc-alt">¿Es funcionario y ya tiene cuenta? <button onClick={() => setPaso('funcionario')}>Inicie sesión</button></p>
          </div>
        )}

        {paso === 'ciudadano' && <PasoCiudadano barrios={barrios} onVolver={() => setPaso('perfil')} onEntrar={entrar} />}
        {paso === 'funcionario' && <PasoFuncionario onVolver={() => setPaso('perfil')} onEntrar={entrar} />}
      </section>
    </div>
  )
}

const CANALES = [
  { id: 'whatsapp', nombre: 'WhatsApp', Icono: MessageCircle, etiqueta: 'Celular (número de prueba)', ejemplo: '300 000 0000' },
  { id: 'sms', nombre: 'SMS', Icono: Smartphone, etiqueta: 'Celular (número de prueba)', ejemplo: '300 000 0000' },
  { id: 'correo', nombre: 'Correo', Icono: Mail, etiqueta: 'Correo electrónico', ejemplo: 'nombre@correo.com' },
]

function PasoCiudadano({ barrios, onVolver, onEntrar }) {
  const [barrio, setBarrio] = useState('')
  const [canal, setCanal] = useState('whatsapp')
  const [contacto, setContacto] = useState('')
  const [autoriza, setAutoriza] = useState(false)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const c = CANALES.find((x) => x.id === canal)

  async function activar(e) {
    e.preventDefault()
    setError('')
    const b = barrios.find((x) => x.barrio === barrio)
    if (!b) return setError('Escoja su barrio.')
    if (canal === 'correo' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contacto.trim())) return setError('Escriba un correo válido.')
    if (canal !== 'correo' && !/^3\d{9}$/.test(contacto.replace(/\D/g, '').replace(/^57/, ''))) return setError('Escriba un celular de 10 dígitos que empiece por 3 (número de prueba).')
    if (!autoriza) return setError('Para recibir alertas debe marcar la autorización.')
    setEnviando(true)
    try {
      const s = await suscribir({ id_zona: b.id_zona, barrio: b.barrio, canal, contacto, autoriza: true })
      onEntrar({ rol: 'publico', nombre: 'Ciudadano', suscripcion: s })
    } catch (err) { setError(err.message) } finally { setEnviando(false) }
  }

  return (
    <form className="acc-card" onSubmit={activar}>
      <div className="acc-cab"><button type="button" className="acc-volver" onClick={onVolver}><ArrowLeft size={14} /> Volver</button><span className="acc-paso">Paso 2 de 2 · Ciudadano</span></div>
      <h2>Reciba alertas de su barrio</h2>
      <p className="acc-sub">Le avisaremos por el medio que escoja si la lluvia pone en riesgo su sector. Es opcional: puede entrar sin activar alertas.</p>
      <label>Barrio</label>
      <select value={barrio} onChange={(e) => { setBarrio(e.target.value); setError('') }}>
        <option value="">Escoja su barrio…</option>
        {barrios.map((b) => <option key={b.barrio + b.id_zona} value={b.barrio}>{b.barrio} ({b.id_zona})</option>)}
      </select>
      <label>¿Cómo quiere recibir las alertas?</label>
      <div className="acc-canales">
        {CANALES.map(({ id, nombre, Icono }) => (
          <button type="button" key={id} className={`acc-canal ${id} ${canal === id ? 'sel' : ''}`}
            onClick={() => { setCanal(id); setContacto(''); setError('') }}>
            <Icono size={18} /> {nombre}
          </button>
        ))}
      </div>
      <label>{c.etiqueta}</label>
      <input value={contacto} onChange={(e) => { setContacto(e.target.value); setError('') }} placeholder={c.ejemplo}
        inputMode={canal === 'correo' ? 'email' : 'tel'} type={canal === 'correo' ? 'email' : 'text'} />
      <label className="acc-check">
        <input type="checkbox" checked={autoriza} onChange={(e) => { setAutoriza(e.target.checked); setError('') }} />
        <span>Autorizo el uso de mi {canal === 'correo' ? 'correo' : 'número'} solo para recibir alertas de riesgo de mi barrio (Ley 1581 de 2012). Puedo darme de baja cuando quiera.</span>
      </label>
      {error && <p className="acc-error">{error}</p>}
      <button className={`acc-btn ${canal === 'whatsapp' ? 'wa' : canal === 'sms' ? 'sms' : 'mail'}`} disabled={enviando}>
        <c.Icono size={17} /> {enviando ? 'Activando…' : `Activar alertas por ${c.nombre}`}
      </button>
      <p className="acc-alt"><button type="button" onClick={() => onEntrar({ rol: 'publico', nombre: 'Ciudadano' })}>Entrar sin alertas <ArrowRight size={13} /></button></p>
    </form>
  )
}

function PasoFuncionario({ onVolver, onEntrar }) {
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function ingresar(e) {
    e.preventDefault()
    setError('')
    if (!usuario.trim() || !clave) return setError('Escriba su usuario y contraseña.')
    setEnviando(true)
    try {
      const r = await iniciarSesion(usuario.trim(), clave)
      onEntrar({ rol: r.rol, nombre: r.nombre, token: r.token })
    } catch (err) { setError(err.message) } finally { setEnviando(false) }
  }

  return (
    <form className="acc-card" onSubmit={ingresar}>
      <div className="acc-cab"><button type="button" className="acc-volver" onClick={onVolver}><ArrowLeft size={14} /> Volver</button><span className="acc-paso f">Paso 2 de 2 · Funcionario</span></div>
      <h2>Iniciar sesión</h2>
      <p className="acc-sub">Acceso para el equipo de prevención del riesgo y los funcionarios de campo.</p>
      <label>Usuario</label>
      <input value={usuario} onChange={(e) => { setUsuario(e.target.value); setError('') }} autoComplete="username" placeholder="Ingrese su usuario" />
      <label>Contraseña</label>
      <input type="password" value={clave} onChange={(e) => { setClave(e.target.value); setError('') }} autoComplete="current-password" placeholder="Ingrese su contraseña" />
      {error && <p className="acc-error">{error}</p>}
      <button className="acc-btn" disabled={enviando}><LogIn size={16} /> {enviando ? 'Verificando…' : 'Iniciar sesión'}</button>
      <div className="acc-info"><b>Acceso restringido</b><p>Las cuentas de funcionario las crea el administrador; no hay registro abierto. Con esta cuenta verá viviendas, puntajes, el plan completo y los envíos de alerta.</p></div>
    </form>
  )
}
