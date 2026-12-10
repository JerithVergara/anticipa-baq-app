
import { useState, useEffect } from 'react'
import {
  ShieldCheck,
  House,
  Users,
  Building2,
  MapPin,
  Waves,
  Mountain,
  Flame,
  Activity,
  Map,
  ChartColumn,
  CloudRain,
  AlertTriangle,
  Bot,
  BellRing,
  LogOut
} from 'lucide-react'

import ReactECharts from 'echarts-for-react'
import './App.css'
import MapViewer from './components/MapViewer'
import NewProject from './components/NewProject'
import PreventionPlan from './components/PreventionPlan'
import ImpactPanel from './components/ImpactPanel'
import AlertsPanel from './components/AlertsPanel'
import AsistenteIA from './components/AsistenteIA'
import NotificacionesPanel from './components/NotificacionesPanel'
import BandejaCiudadano from './acceso/BandejaCiudadano'

const indicadores = [
  { nombre: 'Inmuebles', valor: '910', Icono: House },
  { nombre: 'Hogares', valor: '1.220', Icono: Building2 },
  { nombre: 'Personas', valor: '4.560', Icono: Users },
  { nombre: 'Zonas', valor: '14', Icono: MapPin }
]

const amenazas = [
  { nombre: 'Inundación', Icono: Waves },
  { nombre: 'Deslizamiento', Icono: Mountain },
  { nombre: 'Incendio', Icono: Flame }
]

const navegacion = [
  { nombre: 'Mapa de riesgo', Icono: Map },
  { nombre: 'Plan preventivo', Icono: ShieldCheck },
  { nombre: 'Nuevo proyecto', Icono: Building2 },
  { nombre: 'Indicadores', Icono: ChartColumn },
  { nombre: 'Alertas tempranas', Icono: CloudRain },
  { nombre: 'Asistente IA', Icono: Bot },
  { nombre: 'Notificaciones', Icono: BellRing }
]

function Panel({ titulo, children }) {
  return (
    <section className="panel">
      <h3 className="panel-title">{titulo}</h3>
      {children}
    </section>
  )
}

function App({ sesion = { rol: 'funcionario' }, onSalir }) {
  const esFuncionario = sesion.rol === 'funcionario'
  const [amenaza, setAmenaza] = useState('Inundación')
  const [modulo, setModulo] = useState('Mapa de riesgo')
  const [simulado, setSimulado] = useState(false)
  const [planPresupuestal, setPlanPresupuestal] = useState(null)
  const [rol, setRol] = useState(esFuncionario ? 'funcionario' : 'publico')



const [datos, setDatos] = useState(null)
const [indicadoresMapa, setIndicadoresMapa] = useState(null)
const [zonaSeleccionada, setZonaSeleccionada] = useState(null)
const [inmuebleSeleccionado, setInmuebleSeleccionado] = useState(null)
const [horaAlerta, setHoraAlerta] = useState(null)
const [terreno, setTerreno] = useState(null)
const [seleccionandoTerreno, setSeleccionandoTerreno] = useState(false)
const [zonasPrioritarias, setZonasPrioritarias] = useState([])

useEffect(() => {
  fetch('/data/plan_zonas.json')
    .then(respuesta => {
      if (!respuesta.ok) {
        throw new Error('Error al cargar las zonas')
      }

      return respuesta.json()
    })
    .then(zonas => {
      const ordenadas = [...zonas]
        .sort((a, b) => a.orden - b.orden)
        .slice(0, 3)

      setZonasPrioritarias(ordenadas)
    })
    .catch(error => console.error(error))
}, [])

useEffect(() => {
  if (
    modulo !== 'Mapa de riesgo' ||
    amenaza !== 'Todas' ||
    horaAlerta != null ||
    seleccionandoTerreno
  ) {
    setPlanPresupuestal(null)
  }
}, [modulo, amenaza, horaAlerta, seleccionandoTerreno])


useEffect(() => {

  if (modulo !== 'Mapa de riesgo') {

    setSimulado(false)
    setIndicadoresMapa(null)
    setZonaSeleccionada(null)
    setInmuebleSeleccionado(null)

    window.speechSynthesis?.cancel()

  }

}, [modulo])

useEffect(() => {
  setZonaSeleccionada(null)
  setInmuebleSeleccionado(null)
  window.speechSynthesis?.cancel()
}, [amenaza])


useEffect(() => {
  const recibirZona = (evento) => {
    if (evento.origin !== window.location.origin) return

    const iframe = document.querySelector('.real-map-frame')

    if (!iframe || evento.source !== iframe.contentWindow) return

if (evento.data?.tipo === 'ROL_ACTUALIZADO') {

  // Consulta pública: el ciudadano no puede pasar a la vista de funcionario
  if (!esFuncionario) {
    try { iframe.contentDocument?.querySelector('[data-menu="mRol"]')?.closest('.menu')?.style.setProperty('display', 'none') } catch { /* mapa aún cargando */ }
    if (evento.data.rol !== 'publico') {
      iframe.contentWindow.postMessage({ tipo: 'SINCRONIZAR_ROL', rol: 'publico' }, window.location.origin)
      return
    }
  }

  setRol(evento.data.rol)
  setZonaSeleccionada(null)
  setInmuebleSeleccionado(null)
  setPlanPresupuestal(null)

  window.speechSynthesis?.cancel()

  return
}

   if (evento.data?.tipo === 'INDICADORES_ACTUALIZADOS') {
  setIndicadoresMapa(evento.data.indicadores)
  return
} 
 if (evento.data?.tipo === 'PLAN_ACTUALIZADO') {
  setSimulado(evento.data.ejecutado)
  setZonaSeleccionada(null)
  setInmuebleSeleccionado(null)
  return
}
if (evento.data?.tipo === 'TERRENO_SELECCIONADO') {
  setTerreno(evento.data.coordenadas)
  setSeleccionandoTerreno(false)
  setModulo('Nuevo proyecto')
  return
}
    
if (evento.data?.tipo === 'ZONA_SELECCIONADA') {
  setZonaSeleccionada(evento.data.zona)
  setInmuebleSeleccionado(null)
}

if (evento.data?.tipo === 'INMUEBLE_SELECCIONADO') {
  setInmuebleSeleccionado(evento.data.inmueble)
  setZonaSeleccionada(null)

  console.log(
    'INMUEBLE SELECCIONADO:',
    evento.data.inmueble
  )
}

  }

  window.addEventListener('message', recibirZona)

  return () => {
    window.removeEventListener('message', recibirZona)
  }
}, [])

const [errorDatos, setErrorDatos] = useState(null)

useEffect(() => {
  fetch('/data/plan.json')
    .then(respuesta => {
      if (!respuesta.ok) {
        throw new Error('Error al cargar los datos')
      }
      return respuesta.json()
    })
    .then(informacion => setDatos(informacion))
    .catch(error => setErrorDatos(error.message))
}, [])

const niveles = indicadoresMapa?.niveles
  ?? datos?.indicadores?.inmuebles_por_nivel
const poblacion = indicadoresMapa
  ?? datos?.indicadores?.en_riesgo_critico
const meta = datos?.meta_fisica

const criticosAntes = meta?.criticos_antes
const criticosDespues = meta
  ? meta.criticos_antes - meta.criticos_que_bajan_de_nivel
  : null


const graficoRiesgo = {
  tooltip: { trigger: 'item' },
  color: ['#ff405d', '#ff9635', '#facc15', '#00d9a3'],
  series: [{
    type: 'pie',
    radius: ['45%', '85%'],
    label: { show: false },
    data: niveles ? [
      { value: niveles['Crítico'], name: 'Crítico' },
      { value: niveles['Alto'], name: 'Alto' },
      { value: niveles['Medio'], name: 'Medio' },
      { value: niveles['Bajo'], name: 'Bajo' }
    ] : []
  }]
}


const graficoImpacto = {
  grid: {
    left: 75,
    right: 30,
    top: 5,
    bottom: 5
  },
  xAxis: {
    type: 'value',
    show: false,
    min: 0,
    max: 110
  },
  yAxis: {
    type: 'category',
    data: ['Después', 'Antes'],
    axisLabel: {
      color: '#9cb8d3',
      fontSize: 11
    },
    axisLine: { show: false },
    axisTick: { show: false }
  },
  series: [{
    type: 'bar',
    barWidth: 12,
    label: {
      show: true,
      position: 'right',
      distance: 8,
      color: '#ffffff'
    },
    data: [
      {
        value: criticosDespues ?? '-',
        itemStyle: { color: '#00bfa6' }
      },
      {
        value: criticosAntes ?? '-',
        itemStyle: { color: '#ff405d' }
      }
    ]
  }]
}


  return (
    <div className="command-center">

      <header className="top-header">
       

<div className="system-status">
  <span className="status-dot"></span>

  {errorDatos
    ? 'ERROR AL CARGAR DATOS'
    : datos
      ? (rol === 'funcionario'
          ? 'MODO FUNCIONARIO'
          : 'MODO CONSULTA PÚBLICA')
      : 'CARGANDO DATOS...'}

</div>



        <div className="brand">
          <ShieldCheck size={30} />
          <div>
            <h1>ANTICIPA <span>BAQ</span></h1>
            <p>CENTRO DE CONTROL TERRITORIAL</p>
          </div>
        </div>

        <div className="location">
          <MapPin size={16} />
          Barranquilla, Colombia
          {onSalir && (
            <button className="logout-btn" onClick={onSalir} title="Cerrar sesión">
              <LogOut size={14} /> {esFuncionario ? 'Cerrar sesión' : 'Salir'}
            </button>
          )}
        </div>
      </header>

      <main className="dashboard">

        <aside className="left-panel">

          <Panel titulo="Resumen territorial">
            <div className="stats-grid">
              {indicadores.map(({ nombre, valor, Icono }) => (
                <div className="stat" key={nombre}>
                  <Icono size={20} />
                  <strong>{valor}</strong>
                  <span>{nombre}</span>
                </div>
              ))}
            </div>
          </Panel>

          <Panel titulo="Distribución del riesgo">
            <ReactECharts
              option={graficoRiesgo}
              style={{ height: 55 }}
            />

            <div className="risk-legend">
              <span><i className="red" /> Crítico</span>
              <span><i className="orange" /> Alto</span>
              <span><i className="yellow" /> Medio</span>
              <span><i className="green" /> Bajo</span>
            </div>

            
<div className="map-risk-legend">

  <h4>PRIORIDAD DE LAS ZONAS</h4>

  <div className="legend-priority-row">
    <i style={{ background: '#dc2626' }} />
    <span>Prioridad alta</span>
  </div>

  <div className="legend-priority-row">
    <i style={{ background: '#f97316' }} />
    <span>Prioridad media</span>
  </div>

  <div className="legend-priority-row">
    <i style={{ background: '#facc15' }} />
    <span>Prioridad baja</span>
  </div>

  
<small style={{
  color: simulado ? '#34d399' : '#8fb6d4'
}}>
  {simulado
    ? 'Escenario posterior al plan preventivo'
    : 'Escenario inicial del territorio'}
</small>


</div>

          </Panel>

         
<Panel titulo="Población vulnerable en riesgo crítico">

  <div className="population-row">
    <Users size={18} />
    Menores de 5 años
    <strong>{poblacion?.menores_5 ?? '—'}</strong>
  </div>

  <div className="population-row">
    <Users size={18} />
    Adultos mayores
    <strong>{poblacion?.adultos_mayores ?? '—'}</strong>
  </div>

  <div className="population-row">
    <Users size={18} />
    Personas con discapacidad
    <strong>{poblacion?.personas_discapacidad ?? '—'}</strong>
  </div>

</Panel>


        </aside>

        <section className="central-panel">

          <div className="map-toolbar">
            {amenazas.map(({ nombre, Icono }) => (
              <button
                key={nombre}
                className={amenaza === nombre ? 'selected' : ''}
                onClick={() => setAmenaza(nombre)}
              >
                <Icono size={17} />
                {nombre}
              </button>
            ))}
          </div>

          <div className="map-area">

            <div className="map-label">
              <Activity size={16} />
              VISOR TERRITORIAL
            </div>



{modulo === 'Nuevo proyecto' ? (
  
<NewProject
  key={amenaza}
  amenaza={amenaza}
  terreno={terreno}
  onSeleccionarTerreno={() => {
    setSeleccionandoTerreno(true)
    setHoraAlerta(null)
    setAmenaza('Todas')
    setModulo('Mapa de riesgo')
  }}
/>

) : modulo === 'Plan preventivo' ? (
  
<PreventionPlan
  onVerMapa={plan => {
    setPlanPresupuestal(plan)
    setHoraAlerta(null)
    setAmenaza('Todas')
    setModulo('Mapa de riesgo')
  }}
/>

) : modulo === 'Indicadores' ? (
  <ImpactPanel />
) : modulo === 'Notificaciones' && esFuncionario ? (
  <NotificacionesPanel sesion={sesion} />
) : modulo === 'Asistente IA' ? (
  <AsistenteIA rol={rol === 'funcionario' ? 'funcionario' : 'publico'} />
) : modulo === 'Alertas tempranas' ? (
<AlertsPanel
  onVerMapa={(hora) => {
    setHoraAlerta(hora)
    setZonaSeleccionada(null)
    setInmuebleSeleccionado(null)
    setAmenaza('Todas')
    setModulo('Mapa de riesgo')
  }}
/>
 

) : (
 

<MapViewer
  amenaza={amenaza}
  horaAlerta={horaAlerta}
  seleccionandoTerreno={seleccionandoTerreno}
  planPresupuestal={planPresupuestal}
  rol={rol}
  onSalirPlan={() => {
    setPlanPresupuestal(null)
    setZonaSeleccionada(null)
    setInmuebleSeleccionado(null)
    setAmenaza('Inundación')
  }}
/>
)}

{modulo === 'Mapa de riesgo' && (
  <div className="map-footer">
    <span>VISUALIZACIÓN 3D</span>
    <span>DATOS SINTÉTICOS</span>
  </div>
)}



          </div>

        </section>

        <aside className="right-panel">

          
<Panel titulo="Análisis territorial">

  
{inmuebleSeleccionado ? (

  <div className="zone-analysis">

    <div className="zone-reference">
      INMUEBLE {inmuebleSeleccionado.id}
    </div>

    <h3>Ficha individual</h3>

    <p className="zone-threat">
      Zona: {inmuebleSeleccionado.zona}
    </p>

    <p className="zone-threat">
      Amenaza: {inmuebleSeleccionado.amenaza}
    </p>

    <div
      className="zone-critical-circle"
      style={{
        borderColor: ({
          'Crítico': '#f43f5e',
          'Alto': '#fb923c',
          'Medio': '#fbbf24',
          'Bajo': '#34d399'
        })[inmuebleSeleccionado.nivel] || '#00d9ff'
      }}
    >
      <strong>
        {inmuebleSeleccionado.puntaje}
      </strong>
    </div>

    <p className="zone-critical-label"
      style={{
        color: ({
          'Crítico': '#f43f5e',
          'Alto': '#fb923c',
          'Medio': '#fbbf24',
          'Bajo': '#34d399'
        })[inmuebleSeleccionado.nivel] || '#00d9ff'
      }}
    >
      RIESGO {inmuebleSeleccionado.nivel}
    </p>

    <div className="zone-stat">
      <span>Posición de prioridad</span>
      <strong>
        {inmuebleSeleccionado.posicion ?? '—'}
      </strong>
    </div>

    <div className="zone-vulnerable-title">
      FACTORES DE RIESGO
    </div>

    {(inmuebleSeleccionado.aportes || []).map(
      ([nombre, valor], i) => (
        <div className="zone-stat" key={i}>
          <span>{nombre}</span>
          <strong>{valor}</strong>
        </div>
      )
    )}

    <div className="zone-recommendation">

      <small>MEDIDAS RECOMENDADAS</small>

      {(inmuebleSeleccionado.medidas || []).map(
        (medida, i) => (
          <p key={i}>• {medida}</p>
        )
      )}

    </div>

    <button
      className="zone-audio-button"
      onClick={() => {
        if (!('speechSynthesis' in window)) return

        window.speechSynthesis.cancel()

        const audio = new SpeechSynthesisUtterance(`
          Análisis individual del inmueble.
          Zona ${inmuebleSeleccionado.zona}.
          Amenaza de ${inmuebleSeleccionado.amenaza}.
          Puntaje de riesgo
          ${inmuebleSeleccionado.puntaje}.
          Nivel de riesgo
          ${inmuebleSeleccionado.nivel}.
          Medidas recomendadas:
          ${(inmuebleSeleccionado.medidas || []).join('. ')}
        `)

        audio.lang = 'es-CO'
        audio.rate = 0.95

        window.speechSynthesis.speak(audio)
      }}
    >
      🔊 Escuchar análisis
    </button>

    <button
      className="zone-audio-button"
      onClick={() => window.speechSynthesis?.cancel()}
    >
      ■ Detener audio
    </button>

  </div>

) : zonaSeleccionada ? (


    <div className="zone-analysis">

      <div className="zone-reference">
        ZONA {zonaSeleccionada.id}
        {' · '}ORDEN {zonaSeleccionada.orden}
      </div>

      <h3>{zonaSeleccionada.barrios}</h3>

    
<button
  className="zone-audio-button"
  onClick={() => {
    if (!('speechSynthesis' in window)) {
      alert('Tu navegador no admite lectura por voz')
      return
    }

    window.speechSynthesis.cancel()

    const mensaje = new SpeechSynthesisUtterance(`
      Análisis territorial.
      Zona ${zonaSeleccionada.id}.
      Sector ${zonaSeleccionada.barrios}.
      Amenaza de ${zonaSeleccionada.amenaza}.
      Se identifican ${zonaSeleccionada.criticos}
      inmuebles en riesgo crítico.
      La zona cuenta con
      ${zonaSeleccionada.inmuebles} inmuebles
      y ${zonaSeleccionada.personas} personas.
      ${zonaSeleccionada.medida
        ? 'Intervención recomendada: ' +
          zonaSeleccionada.medida + '. ' +
          (zonaSeleccionada.justificacion ?? '')
        : ''}
    `)

    mensaje.lang = 'es-CO'
    mensaje.rate = 0.95
    mensaje.pitch = 1

    window.speechSynthesis.speak(mensaje)
  }}
>
  🔊 Escuchar análisis
</button>

<button
  className="zone-audio-button"
  onClick={() => window.speechSynthesis?.cancel()}
>
  ■ Detener audio
</button>


      <p className="zone-threat">
        {zonaSeleccionada.amenaza}
      </p>

     
<div className="zone-risk-grid">

  <div className="zone-risk-item">

    <div className="zone-critical-circle">
      <strong>{zonaSeleccionada.criticos}</strong>
    </div>

    <p className="zone-critical-label">
      INMUEBLES CRÍTICOS
    </p>

  </div>

  <div className="zone-risk-item">

    <div className="zone-average-circle">
      <strong>
        {zonaSeleccionada.riesgoPromedio != null
          ? Number(zonaSeleccionada.riesgoPromedio)
              .toLocaleString('es-CO', {
                maximumFractionDigits: 1
              })
          : '—'}
      </strong>
      <small>/ 100</small>
    </div>

    <p className="zone-average-label">
      RIESGO PROMEDIO
    </p>

  </div>

</div>


      <div className="zone-stat">
        <span>Inmuebles</span>
        <strong>{zonaSeleccionada.inmuebles}</strong>
      </div>

      <div className="zone-stat">
        <span>Personas</span>
        <strong>{zonaSeleccionada.personas}</strong>
      </div>

      
<div className="zone-vulnerable-title">
  POBLACIÓN VULNERABLE EN CRÍTICO
</div>

<div className="zone-stat">
  <span>Menores de 5 años</span>
  <strong style={{ color: '#a78bfa' }}>
    {zonaSeleccionada.menores}
  </strong>
</div>

<div className="zone-stat">
  <span>Adultos mayores</span>
  <strong style={{ color: '#00b8ff' }}>
    {zonaSeleccionada.adultos}
  </strong>
</div>

<div className="zone-stat">
  <span>Personas con discapacidad</span>
  <strong style={{ color: '#ff405d' }}>
    {zonaSeleccionada.discapacidad}
  </strong>
</div>


      {zonaSeleccionada.medida && (
        <div className="zone-recommendation">

          <small>INTERVENCIÓN RECOMENDADA</small>

          <h3>{zonaSeleccionada.medida}</h3>

          <strong>
            ${Number(
              zonaSeleccionada.costo / 1000000
            ).toLocaleString('es-CO')} M COP
          </strong>

          <p>{zonaSeleccionada.justificacion}</p>

<button
  className="zone-simulate-button"
  onClick={() => {

    const iframe = document.querySelector(
      '.real-map-frame'
    )

    iframe?.contentWindow?.postMessage(
      {
        tipo: 'SIMULAR_ZONA',
        id: zonaSeleccionada.id
      },
      window.location.origin
    )

  }}
>
  ▶ Simular {zonaSeleccionada.amenaza}
</button>

        

        </div>
      )}

    </div>

  ) : (

    <div className="zone-empty">
  <h3>Explora el territorio</h3>

  <p>
    Selecciona una zona de amenaza o un inmueble
    en el mapa para consultar su nivel de riesgo,
    población expuesta y medidas de prevención.
  </p>
</div>

  )}

</Panel>

          

          
{rol === 'funcionario' && (
  <Panel titulo="Plan de prevención">


{zonasPrioritarias.map(zona => (
  <div className="plan-row" key={zona.id_zona}>

    <b>
      {String(zona.orden).padStart(2, '0')}
    </b>

    <span>{zona.id_zona}</span>

    <small>
      {zona.medida_principal ?? 'Consultar medida'}
    </small>

  </div>
))}

{zonasPrioritarias.length === 0 && (
  <small>No hay zonas prioritarias disponibles.</small>
)}

            
<button
  className="simulate-button"
  onClick={() => {
    const iframe = document.querySelector(
      '.real-map-frame'
    )

    if (!iframe) {
      setModulo('Mapa de riesgo')
      return
    }

    iframe.contentWindow.postMessage({
      tipo: 'EJECUTAR_PLAN'
    }, window.location.origin)
  }}
>
  <ShieldCheck size={17} />
  {simulado ? 'Restablecer escenario' : 'Simular plan'}
</button>


          </Panel>
)}

          <Panel titulo="Impacto del plan completo">

            <ReactECharts
              option={graficoImpacto}
              style={{ height: 75 }}
            />

            <div className="impact">
              <strong>
                {meta ? `${meta.porcentaje_criticos_que_bajan}%` : '—'}
              </strong>
              <span>Reducción proyectada de críticos</span>
            </div>

          </Panel>

        </aside>

      </main>

      <nav className="bottom-nav">
        {navegacion.filter(({ nombre }) => nombre !== 'Notificaciones' || esFuncionario).map(({ nombre, Icono }) => (
          <button

disabled={
  rol !== 'funcionario' &&
  nombre === 'Plan preventivo'
}

            key={nombre}
            className={modulo === nombre ? 'active' : ''}
            onClick={() => setModulo(nombre)}
          >
            <Icono size={18} />
            {nombre}
          </button>
        ))}
      </nav>

      {sesion.suscripcion && <BandejaCiudadano suscripcion={sesion.suscripcion} />}

      <footer className="footer">
        <AlertTriangle size={13} />
        Prototipo experimental · Resultados ilustrativos
      </footer>

    </div>
  )
}

export default App
