import { useEffect, useRef, useState } from 'react'
import {
  Mic, Square, Send, X, House, CloudRain, ShieldCheck, Bell, Phone,
  Volume2, VolumeX, Bot, FileText, Download, Printer,
} from 'lucide-react'
import { crearAvatar } from './asistente/avatarHablante'
import { iniciarGrabacion } from './asistente/grabarWav'
import {
  cargarDatos, respuestaZona, respuestaTema, respuestaLocal, estadoIA, transcribir, contexto,
} from './asistente/respuestas'
import { turnoAgente, detectarVivienda } from './asistente/agente'
import { descargarFicha, imprimirFicha } from './asistente/ficha'
import './AsistenteIA.css'

const NOMBRE = 'Asistente Anticipa'
const SALUDO = 'Hola, soy el asistente de Anticipa. Toque el botón grande y hágame su pregunta, o escoja una opción.'

// Datos de cada ficha para la lista de documentos
const claveDoc = (f) => (f.tipo === 'barrio' ? `Z-${f.zona.id_zona}` : f.vivienda.id_inmueble)
const tituloDoc = (f) => (f.tipo === 'barrio' ? 'Ficha del barrio' : 'Ficha de la vivienda')
const detalleDoc = (f) => (f.tipo === 'barrio' ? `${f.barrio} · Zona ${f.zona.id_zona}` : `${f.direccion} · ${f.vivienda.barrio}`)

const OPCIONES = [
  { id: 'zona', texto: '¿Mi barrio está en riesgo?', Icono: House, tono: 'rojo' },
  { id: 'lluvia', texto: '¿Qué hago si llueve fuerte?', Icono: CloudRain, tono: 'azul' },
  { id: 'alertas', texto: 'Alertas por lluvia', Icono: Bell, tono: 'naranja' },
  { id: 'plan', texto: 'Plan de prevención', Icono: ShieldCheck, tono: 'verde' },
  { id: 'ficha', texto: 'Ficha de riesgo para imprimir', Icono: FileText, tono: 'morado' },
  { id: 'emergencia', texto: 'Líneas de emergencia', Icono: Phone, tono: 'amarillo' },
]

// rol: 'publico' (consulta pública, solo datos agregados por barrio) o 'funcionario' (datos por vivienda)
export default function AsistenteIA({ onCerrar, rol = 'publico' }) {
  const esFuncionario = rol === 'funcionario'
  const lienzo = useRef(null)
  const avatar = useRef(null)
  const grabacion = useRef(null)
  const [datos, setDatos] = useState(null)
  const [ia, setIa] = useState(null)              // estado del puente QVAC
  const [fase, setFase] = useState('listo')       // listo | escuchando | pensando | hablando
  const [conVoz, setConVoz] = useState(true)
  const [texto, setTexto] = useState('')
  const [historial, setHistorial] = useState([])  // {role, content}
  const [elegirZona, setElegirZona] = useState(false)
  const [aviso, setAviso] = useState('')
  const conversacion = useRef([])   // historial para la IA (con herramientas)
  const memoria = useRef({})        // datos que la persona ya dio: vivienda, punto de encuentro…
  const [documentos, setDocumentos] = useState([])      // fichas que generó la IA
  const [trabajando, setTrabajando] = useState('')

  useEffect(() => {
    avatar.current = crearAvatar(lienzo.current, '/avatar.png')
    speechSynthesis.getVoices()
    cargarDatos().then(setDatos)
    estadoIA().then(setIa)
    const t = setTimeout(() => decir(SALUDO), 700)
    return () => { clearTimeout(t); speechSynthesis.cancel(); grabacion.current?.cancelar() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function decir(t) {
    if (!conVoz || !avatar.current) { setFase('listo'); return }
    setFase('hablando')
    avatar.current.hablar(t, () => setFase('listo'))
  }

  // Guarda el intercambio para que la IA lo recuerde; el recorte empieza siempre en un mensaje de la persona.
  function guardar(mensajes) {
    let c = [...conversacion.current, ...mensajes].slice(-30)
    while (c.length && c[0].role !== 'user') c = c.slice(1)
    conversacion.current = c
  }

  function responder(pregunta, respuesta, fuente, modelo, ficha) {
    setHistorial((h) => [...h, { role: 'user', content: pregunta }, { role: 'assistant', content: respuesta, fuente, modelo, ficha }])
    decir(respuesta)
  }

  const HACIENDO = { buscar_vivienda: 'Buscando su vivienda…', consultar_vivienda: 'Revisando el riesgo de su vivienda…', generar_ficha: 'Preparando su ficha…' }

  async function preguntar(pregunta) {
    if (!pregunta.trim() || !datos) return
    avatar.current?.callar()
    setElegirZona(false); setTexto(''); setFase('pensando'); setTrabajando(''); setAviso('')
    if (!ia) {
      const r = /ficha|imprim|descarg|document/i.test(pregunta)
        ? 'Para preparar su ficha necesito la inteligencia artificial, y ahora no está conectada. Mientras tanto puede usar las opciones de abajo.'
        : respuestaLocal(datos, pregunta)
      guardar([{ role: 'user', content: pregunta }, { role: 'assistant', content: r }])
      responder(pregunta, r, 'local')
      return
    }
    const v = await detectarVivienda(pregunta).catch(() => null)
    if (v && esFuncionario) memoria.current.vivienda = { id_inmueble: v.id_inmueble, direccion: v.direccion, barrio: v.barrio }
    if (v && !esFuncionario) memoria.current.zona = { id_zona: v.id_zona, barrio: v.barrio }   // público: solo su sector
    const conv = [...conversacion.current, { role: 'user', content: pregunta }]
    let generada = null
    try {
      const { nuevos, texto: t, modelo } = await turnoAgente(conv, contexto(datos), {
        planZonas: datos.planZonas,
        zonas: datos.zonas,
        rol,
        memoria: memoria.current,
        alGenerar: (f) => { generada = f; setDocumentos((d) => [f, ...d.filter((x) => claveDoc(x) !== claveDoc(f))]) },
        alHerramienta: (n) => setTrabajando(HACIENDO[n] || ''),
        alReintento: (n) => setTrabajando(`El servidor de IA está ocupado, reintentando (${n})…`),
      })
      guardar([{ role: 'user', content: pregunta }, ...nuevos])
      setTrabajando('')
      responder(pregunta, t, 'QVAC', modelo, generada)
    } catch (e) {
      console.error('IA QVAC falló:', e)
      setTrabajando('')
      setAviso(`La IA no respondió (${e.name === 'AbortError' ? 'tardó demasiado' : e.message}). Respondí con los datos guardados.`)
      const r = respuestaLocal(datos, pregunta)
      guardar([{ role: 'user', content: pregunta }, { role: 'assistant', content: r }])
      responder(pregunta, r, 'local')
    }
  }

  function opcion(o) {
    if (!datos) return
    avatar.current?.callar()
    if (o.id === 'zona') { setElegirZona(true); decir('Escoja su barrio.'); return }
    if (o.id === 'ficha') { preguntar(esFuncionario ? 'Quiero generar la ficha de riesgo de una vivienda para entregarla en la visita' : 'Quiero la ficha de riesgo de mi barrio para imprimirla'); return }
    setElegirZona(false)
    const r = respuestaTema(datos, o.id)
    guardar([{ role: 'user', content: o.texto }, { role: 'assistant', content: r }])
    responder(o.texto, r, 'datos')
  }

  function zona(z) {
    setElegirZona(false)
    const r = respuestaZona(datos, z.id_zona)
    guardar([{ role: 'user', content: `¿Cómo está ${z.barrios}?` }, { role: 'assistant', content: r }])
    responder(`¿Cómo está ${z.barrios}?`, r, 'datos')
  }

  async function microfono() {
    if (fase === 'escuchando') {
      setFase('pensando')
      try {
        const wav = await grabacion.current.detener()
        const t = await transcribir(wav)
        if (!t?.trim()) throw new Error('vacío')
        preguntar(t)
      } catch {
        setFase('listo')
        setAviso('No pude entender el audio. Escriba su pregunta abajo o use las opciones.')
      }
      return
    }
    avatar.current?.callar(); setAviso('')
    try {
      grabacion.current = await iniciarGrabacion()
      setFase('escuchando')
    } catch {
      setAviso('No hay permiso para usar el micrófono.')
    }
  }

  const ultima = [...historial].reverse().find((m) => m.role === 'assistant')
  const ultimaPregunta = [...historial].reverse().find((m) => m.role === 'user')
  const estado = {
    listo: 'Toque el botón para hablar',
    escuchando: 'Le escucho… toque de nuevo para terminar',
    pensando: 'Pensando…',
    hablando: 'Hablando…',
  }[fase]

  return (
    <div className="asis">
      <header className="asis-top">
        <div className="asis-titulo"><Bot size={15} /> {esFuncionario ? 'ASISTENTE · FUNCIONARIO' : 'ASISTENTE CIUDADANO'}</div>
        <span className={`asis-rol ${esFuncionario ? 'func' : ''}`}>{esFuncionario ? 'Funcionario · datos por vivienda' : 'Consulta pública · datos por barrio'}</span>
        <span className={`asis-ia ${ia ? 'on' : ''}`}>
          <i /> {ia ? `IA QVAC · ${ia.tipo === 'local' ? 'EN ESTE EQUIPO' : 'SERVIDOR DEL EVENTO'}` : 'IA SIN CONEXIÓN · DATOS LOCALES'}
        </span>
        <button className="asis-icono" onClick={() => { setConVoz(!conVoz); avatar.current?.callar(); setFase('listo') }}
          aria-label={conVoz ? 'Silenciar' : 'Activar voz'}>
          {conVoz ? <Volume2 size={17} /> : <VolumeX size={17} />}
        </button>
        {onCerrar && <button className="asis-icono" onClick={onCerrar} aria-label="Cerrar"><X size={18} /></button>}
      </header>

      <div className="asis-cuerpo">
        <aside className="asis-avatar">
          <div className={`asis-cara ${fase}`}><canvas ref={lienzo} /></div>
          <div className="asis-nombre">{NOMBRE}</div>
          <p className="asis-estado">{estado}</p>

          {documentos.length > 0 && (
            <div className="asis-docs">
              <div className="asis-docs-titulo"><FileText size={13} /> DOCUMENTOS GENERADOS</div>
              {documentos.map((f) => (
                <div key={claveDoc(f)} className="asis-doc">
                  <div><b>{tituloDoc(f)}</b><small>{detalleDoc(f)}</small></div>
                  <div className="asis-doc-botones">
                    <button onClick={() => descargarFicha(f)}><Download size={15} /> Descargar</button>
                    <button onClick={() => imprimirFicha(f)}><Printer size={15} /> Imprimir</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>

        <main className="asis-principal">
          <h1>¿En qué le ayudo hoy?</h1>

          <button className={`asis-mic ${fase}`} onClick={microfono} disabled={fase === 'pensando'}>
            <span className="asis-mic-circ">{fase === 'escuchando' ? <Square size={26} /> : <Mic size={30} />}</span>
            <span>{fase === 'escuchando' ? 'Toque para terminar' : 'Toque aquí y hable'}</span>
            {fase === 'escuchando' && <span className="asis-ondas"><i /><i /><i /><i /><i /></span>}
          </button>

          <form className="asis-escribir" onSubmit={(e) => { e.preventDefault(); preguntar(texto) }}>
            <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="o escriba su pregunta aquí…" />
            <button type="submit" aria-label="Enviar"><Send size={18} /></button>
          </form>
          {aviso && <p className="asis-aviso">{aviso}</p>}

          {(ultima || elegirZona || fase === 'pensando') && (
            <section className="asis-respuesta">
              {elegirZona ? (
                <div className="asis-zonas">
                  {datos?.zonas.map((z) => (
                    <button key={z.id_zona} onClick={() => zona(z)}>{z.barrios}</button>
                  ))}
                </div>
              ) : fase === 'pensando' ? (
                <div className="asis-pensando"><i /><i /><i />{trabajando && <span>{trabajando}</span>}</div>
              ) : (
                <>
                  {ultimaPregunta && <p className="asis-pregunta">“{ultimaPregunta.content}”</p>}
                  <p className="asis-texto">{ultima.content}</p>
                  <div className="asis-pie">
                    <button onClick={() => decir(ultima.content)}><Volume2 size={16} /> Escuchar otra vez</button>
                    {ultima.ficha && <>
                      <button className="asis-destacado" onClick={() => descargarFicha(ultima.ficha)}><Download size={16} /> Descargar ficha (PDF)</button>
                      <button onClick={() => imprimirFicha(ultima.ficha)}><Printer size={16} /> Imprimir</button>
                    </>}
                    <small>{ultima.fuente === 'QVAC' ? `Respuesta de la IA de QVAC${ultima.modelo ? ` (${ultima.modelo})` : ''} con datos de Anticipa` : 'Con datos de Anticipa'}</small>
                  </div>
                </>
              )}
            </section>
          )}

          <div className="asis-opciones">
            {OPCIONES.map((o) => (
              <button key={o.id} className={`asis-op ${o.tono}`} onClick={() => opcion(o)}>
                <span className="asis-op-ic"><o.Icono size={22} /></span>
                {o.texto}
              </button>
            ))}
          </div>
        </main>
      </div>
    </div>
  )
}
