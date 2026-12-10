import { useEffect, useRef, useState } from 'react'
import { MessageCircle, Smartphone, Mail, X } from 'lucide-react'
import { mensajesCiudadano } from './api'

const COLOR = { Amarilla: '#ca8a04', Naranja: '#ea580c', Roja: '#b91c1c' }
const ESTILO = {
  whatsapp: { nombre: 'WhatsApp', Icono: MessageCircle, borde: '#25d366', boton: 'linear-gradient(180deg,#0f4a33,#082a1e)', texto: '#d7ffe6' },
  sms: { nombre: 'Mensajes (SMS)', Icono: Smartphone, borde: '#00d9ff', boton: 'linear-gradient(180deg,#104465,#0a2a4a)', texto: '#d9f6ff' },
  correo: { nombre: 'Correo', Icono: Mail, borde: '#ffb347', boton: 'linear-gradient(180deg,#4a3210,#2a1d08)', texto: '#ffe9c7' },
}
const hora = (f) => new Date(f).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })

// Lo que le llega al ciudadano por el canal que escogió (WhatsApp, SMS o correo), simulado.
export default function BandejaCiudadano({ suscripcion }) {
  const canal = suscripcion.canal || 'whatsapp'
  const e = ESTILO[canal]
  const [abierto, setAbierto] = useState(false)
  const [mensajes, setMensajes] = useState([])
  const [leido, setLeido] = useState(null)
  const vistos = useRef(0)
  const [nuevos, setNuevos] = useState(0)

  useEffect(() => {
    const cargar = () => mensajesCiudadano(suscripcion.id).then((r) => {
      setMensajes(r.mensajes)
      if (r.mensajes.length > vistos.current) {
        setNuevos(r.mensajes.length - vistos.current)
        if (vistos.current > 0) { setAbierto(true); setLeido(null) }    // llega una alerta nueva: se abre sola
        vistos.current = r.mensajes.length
      }
    }).catch(() => {})
    cargar()
    const t = setInterval(cargar, 4000)
    return () => clearInterval(t)
  }, [suscripcion.id])

  const fuente = "'Segoe UI', Inter, system-ui, Arial, sans-serif"
  const etiqueta = (m) => COLOR[m.nivel] && (
    <span style={{ display: 'inline-block', background: COLOR[m.nivel], color: '#fff', fontWeight: 700, fontSize: 10, padding: '1px 6px', borderRadius: 3, marginBottom: 4 }}>ALERTA {m.nivel.toUpperCase()}</span>
  )

  return (
    <>
      <button onClick={() => { setAbierto(!abierto); setNuevos(0) }} aria-label={`Ver alertas por ${e.nombre}`}
        style={{ position: 'fixed', right: 22, bottom: 22, zIndex: 900, width: 60, height: 60, borderRadius: '50%', cursor: 'pointer',
          border: `1px solid ${e.borde}`, background: e.boton, color: e.texto, display: 'grid', placeItems: 'center', boxShadow: `0 0 22px ${e.borde}66` }}>
        <e.Icono size={27} />
        {nuevos > 0 && !abierto && <span style={{ position: 'absolute', top: -2, right: -2, background: '#ff405d', color: '#fff', borderRadius: 10, fontSize: 11, padding: '1px 6px' }}>{nuevos}</span>}
      </button>

      {abierto && (
        <div style={{ position: 'fixed', right: 22, bottom: 92, zIndex: 900, width: canal === 'correo' ? 400 : 340, height: 490, borderRadius: canal === 'correo' ? 6 : 26,
          border: `1px solid ${e.borde}88`, background: '#071426', padding: 12, display: 'flex', flexDirection: 'column', boxShadow: '0 0 40px #00000080', fontFamily: fuente, color: '#e2f3ff' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px 10px', borderBottom: '1px solid #1b3c5e' }}>
            <div style={{ width: 32, height: 32, borderRadius: canal === 'correo' ? 6 : '50%', border: `1px solid ${e.borde}`, display: 'grid', placeItems: 'center', color: e.borde }}><e.Icono size={16} /></div>
            <div style={{ flex: 1 }}>
              <b style={{ fontSize: 14 }}>{canal === 'correo' ? 'Bandeja de entrada' : 'Anticipa BAQ · Alertas'}</b>
              <small style={{ display: 'block', fontSize: 11, color: e.borde }}>{e.nombre} · {suscripcion.contacto || suscripcion.celular} · {suscripcion.barrio}</small>
            </div>
            <button onClick={() => setAbierto(false)} aria-label="Cerrar" style={{ background: 'none', border: 0, color: '#82a5c7', cursor: 'pointer' }}><X size={18} /></button>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', marginTop: 10, borderRadius: 10, padding: canal === 'correo' ? 0 : 12, display: 'flex', flexDirection: 'column', gap: canal === 'correo' ? 0 : 10,
            background: canal === 'whatsapp' ? '#0b1e2f' : canal === 'sms' ? '#0a1626' : '#081a30' }}>
            {canal === 'correo' && leido != null && mensajes[leido] ? (
              <div style={{ padding: 14, fontSize: 13, lineHeight: 1.55 }}>
                <button onClick={() => setLeido(null)} style={{ display: 'block', background: 'none', border: 0, color: e.borde, cursor: 'pointer', padding: 0, marginBottom: 10 }}>← Volver a la bandeja</button>
                {etiqueta(mensajes[leido])}
                <b style={{ display: 'block', fontSize: 15, marginBottom: 4 }}>{mensajes[leido].asunto}</b>
                <small style={{ color: '#82a5c7' }}>De: alertas@anticipa-baq.gov.co (simulado) · {hora(mensajes[leido].fecha)}</small>
                <p style={{ whiteSpace: 'pre-line', marginTop: 12, color: '#cfe8ff' }}>{mensajes[leido].mensaje}</p>
              </div>
            ) : canal === 'correo' ? (
              [...mensajes].reverse().map((m) => {
                const i = mensajes.indexOf(m)
                return (
                  <button key={i} onClick={() => setLeido(i)} style={{ textAlign: 'left', background: 'none', border: 0, borderBottom: '1px solid #1b3c5e', padding: '11px 14px', cursor: 'pointer', color: '#e2f3ff', fontFamily: fuente }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#82a5c7' }}><span>Anticipa BAQ</span><span>{hora(m.fecha)}</span></div>
                    <b style={{ display: 'block', fontSize: 13, margin: '2px 0', color: COLOR[m.nivel] ? '#ffb36b' : '#e2f3ff' }}>{m.asunto}</b>
                    <span style={{ fontSize: 12, color: '#a8cce9' }}>{m.mensaje.slice(0, 70)}…</span>
                  </button>
                )
              })
            ) : (
              mensajes.map((m, i) => (
                <div key={i} style={{ borderRadius: canal === 'sms' ? 16 : '10px 10px 10px 2px', padding: '9px 11px', fontSize: 12.5, lineHeight: 1.5, maxWidth: '94%',
                  background: canal === 'sms' ? '#1e2f44' : '#123c33', color: canal === 'sms' ? '#e2f3ff' : '#e7fff3' }}>
                  {etiqueta(m)}
                  <div>{m.mensaje}</div>
                  <small style={{ display: 'block', textAlign: 'right', color: '#8fb3c8', fontSize: 10, marginTop: 3 }}>{hora(m.fecha)}</small>
                </div>
              ))
            )}
          </div>
          <div style={{ textAlign: 'center', fontSize: 10, color: '#ffb36b', letterSpacing: 1, marginTop: 8 }}>{e.nombre.toUpperCase()} SIMULADO · DATOS DE PRUEBA</div>
        </div>
      )}
    </>
  )
}
