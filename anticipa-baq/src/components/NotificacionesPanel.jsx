import { useEffect, useMemo, useState } from 'react'
import { Send, BellRing, RefreshCw, MessageCircle, Users, CloudRain, Smartphone, Mail } from 'lucide-react'
import { bandeja, enviarAlerta } from '../acceso/api'
import './NotificacionesPanel.css'

const NIVELES = ['Amarilla', 'Naranja', 'Roja']
const COLOR = { Amarilla: '#ffd23f', Naranja: '#ff9635', Roja: '#ff405d', Confirmación: '#00d9a3' }

// Bandeja de notificaciones del funcionario (WhatsApp/SMS simulados con números de prueba).
export default function NotificacionesPanel({ sesion }) {
  const [zonas, setZonas] = useState([])
  const [autorizados, setAutorizados] = useState({})
  const [motor, setMotor] = useState([])
  const [zona, setZona] = useState('ZI-01')
  const [nivel, setNivel] = useState('Naranja')
  const [lista, setLista] = useState([])
  const [subs, setSubs] = useState({})
  const [aviso, setAviso] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([
      fetch('/data/zonas_publico.json').then((r) => r.json()),
      fetch('/data/hogares_autorizados.json').then((r) => r.json()),
      fetch('/data/alertas.json').then((r) => r.json()),
    ]).then(([z, h, a]) => {
      setZonas(z.map((x) => ({ ...x, nombre: a.nombres?.[x.id_zona] || x.barrios })))
      setAutorizados(h)
      setMotor(a.notificaciones || [])
    }).catch(() => setError('No se pudieron leer los datos de zonas.'))
  }, [])

  async function cargar() {
    try {
      const r = await bandeja(sesion.token)
      setLista(r.notificaciones)
      const porZona = {}
      for (const x of r.suscriptores_por_zona) {
        porZona[x.id_zona] = porZona[x.id_zona] || { whatsapp: 0, sms: 0, correo: 0 }
        porZona[x.id_zona][x.canal] = x.n
      }
      setSubs(porZona)
      setError('')
    } catch (e) { setError(e.message) }
  }
  useEffect(() => { cargar(); const t = setInterval(cargar, 4000); return () => clearInterval(t) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const z = useMemo(() => zonas.find((x) => x.id_zona === zona), [zonas, zona])
  const hog = autorizados[zona] || { hogares: 0, autorizados: 0 }

  async function enviar(idZona = zona, niv = nivel) {
    setAviso(''); setError('')
    const zz = zonas.find((x) => x.id_zona === idZona)
    try {
      const r = await enviarAlerta(sesion.token, {
        id_zona: idZona, nivel: niv, zona_nombre: zz?.nombre || idZona,
        hogares_autorizados: autorizados[idZona]?.autorizados || 0,
      })
      const c = r.por_canal || {}
      setAviso(`Alerta ${niv} enviada (simulada): ${c.whatsapp || 0} por WhatsApp, ${c.sms || 0} por SMS, ${c.correo || 0} por correo y ${r.hogares_autorizados} hogares autorizados del censo.`)
      cargar()
    } catch (e) { setError(e.message) }
  }

  return (
    <div className="notif">
      <div className="notif-col">
        <div className="notif-titulo"><BellRing size={15} /> ENVIAR ALERTA POR ZONA</div>
        <label>Zona</label>
        <select value={zona} onChange={(e) => setZona(e.target.value)}>
          {zonas.map((x) => <option key={x.id_zona} value={x.id_zona}>{x.id_zona} · {x.nombre}</option>)}
        </select>
        <label>Nivel</label>
        <div className="notif-niveles">
          {NIVELES.map((n) => (
            <button key={n} className={nivel === n ? 'sel' : ''} style={{ '--c': COLOR[n] }} onClick={() => setNivel(n)}>{n}</button>
          ))}
        </div>
        <div className="notif-dest">
          <div><MessageCircle size={14} /> <b>{subs[zona]?.whatsapp || 0}</b> por WhatsApp · <Smartphone size={14} /> <b>{subs[zona]?.sms || 0}</b> por SMS · <Mail size={14} /> <b>{subs[zona]?.correo || 0}</b> por correo</div>
          <div><Users size={14} /> <b>{hog.autorizados}</b> de {hog.hogares} hogares autorizaron avisos</div>
          <small>Cada suscriptor recibe el aviso por el canal que escogió. A los hogares del censo solo se les avisa si acepta_notificaciones = True. Todo es simulado (datos de prueba).</small>
        </div>
        <button className="notif-btn" onClick={() => enviar()}><Send size={15} /> Enviar alerta {nivel.toLowerCase()} a {z?.nombre || zona}</button>
        {aviso && <p className="notif-ok">{aviso}</p>}
        {error && <p className="notif-error">{error}</p>}

        <div className="notif-titulo" style={{ marginTop: 18 }}><CloudRain size={15} /> ALERTAS DEL MOTOR DE LLUVIA (SEP 2026)</div>
        <div className="notif-motor">
          {motor.slice(0, 12).map((m, i) => (
            <div key={i} className="notif-motor-fila">
              <span className="notif-nivel" style={{ '--c': COLOR[m.nivel] }}>{m.nivel}</span>
              <div><b>{m.nombre_zona}</b><small>{m.envio.slice(0, 16)} · {m.hogares_notificados} hogares autorizados</small></div>
              <button onClick={() => enviar(m.id_zona, m.nivel)}>Reenviar</button>
            </div>
          ))}
        </div>
      </div>

      <div className="notif-col">
        <div className="notif-titulo"><MessageCircle size={15} /> BANDEJA DE NOTIFICACIONES <button className="notif-ref" onClick={cargar} aria-label="Actualizar"><RefreshCw size={13} /></button></div>
        <div className="notif-lista">
          {lista.length === 0 && <p className="notif-vacio">Todavía no hay envíos. Envíe una alerta o espere a que un ciudadano active sus alertas.</p>}
          {lista.map((n) => (
            <div key={n.id} className="notif-msg">
              <div className="notif-msg-cab">
                <span className="notif-nivel" style={{ '--c': COLOR[n.nivel] || '#00d9ff' }}>{n.nivel}</span>
                <span>{{ whatsapp: 'WhatsApp', sms: 'SMS', correo: 'Correo' }[n.canal] || n.canal}</span><span className="notif-dest-txt">→ {n.destino}</span>
                <span className="notif-hora">{new Date(n.fecha).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              {n.asunto && <p className="notif-asunto">Asunto: {n.asunto}</p>}
              <p>{n.mensaje}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
