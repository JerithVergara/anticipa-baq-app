
import { useState, useEffect } from 'react'
import ReactECharts from 'echarts-for-react'
import './AlertsPanel.css'
export default function AlertsPanel({ onVerMapa }) {

  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [hora, setHora] = useState(0)
  const [zona, setZona] = useState('')

  useEffect(() => {
    fetch('/data/alertas.json')
      .then(r => {
        if (!r.ok) {
          throw new Error('No se pudieron cargar las alertas')
        }
        return r.json()
      })
      .then(d => {
        setDatos(d)
        setZona(Object.keys(d.nivel_por_zona || {})[0] || '')
      })
      .catch(e => setError(e.message))
  }, [])

  if (error) {
    return <div className="alerts-module">{error}</div>
  }

  if (!datos) {
    return (
      <div className="alerts-module">
        Cargando sistema de alertas...
      </div>
    )
  }

  const zonas = Object.keys(datos.nivel_por_zona || {})
  const horas = datos.horas || []
  const lluvia = datos.lluvia_por_zona?.[zona] || []
  const niveles = datos.nivel_por_zona?.[zona] || []

  const nivel = niveles[hora]
  const precipitacion = lluvia[hora]

  const nombres = [
    'Sin alerta',
    'Amarilla',
    'Naranja',
    'Roja'
  ]

  const colores = [
    '#34d399',
    '#facc15',
    '#fb923c',
    '#f43f5e'
  ]

  const color = colores[nivel] || '#8fb6d4'

  const registros = (datos.notificaciones || [])
    .filter(n => n.id_zona === zona)

  const notificaciones = registros.filter(n =>
    n.envio?.replace(' ', 'T').slice(0, 16)
      === horas[hora]?.slice(0, 16)
  )

  const grafico = {
    tooltip: { trigger: 'axis' },

    grid: {
      left: 40,
      right: 15,
      top: 15,
      bottom: 35
    },

    xAxis: {
      type: 'category',
      data: horas,
      axisLabel: {
        color: '#8fb6d4',
        formatter: valor => valor.slice(8, 13)
      }
    },

    yAxis: {
      type: 'value',
      axisLabel: { color: '#8fb6d4' },
      splitLine: {
        lineStyle: { color: '#244766' }
      }
    },

    series: [{
      type: 'bar',
      data: lluvia,
      itemStyle: { color: '#00b8d9' },
      markLine: {
        symbol: 'none',
        data: [{ xAxis: hora }],
        lineStyle: { color: '#ffffff' },
        label: { show: false }
      }
    }]
  }

  return (

    <div className="alerts-module">

      <header className="alerts-header">
        <h2>CENTRO DE ALERTAS TEMPRANAS</h2>
        <p>Escenarios de lluvia · Septiembre 2026</p>
      </header>

      <div className="alerts-controls">

        <label>
          Zona monitoreada

          <select
            value={zona}
            onChange={e => setZona(e.target.value)}
          >
            {zonas.map(z => (
              <option key={z} value={z}>
                {z}
              </option>
            ))}
          </select>
        </label>

        <label>
          Fecha y hora

          <strong>
            {horas[hora]?.replace('T', ' ')}
          </strong>
        </label>

      </div>

      <div className="alerts-stats">

        <div className="alerts-stat">
          <small>Nivel de alerta</small>
          <strong style={{ color }}>
            {nombres[nivel] ?? 'Sin datos'}
          </strong>
        </div>

        <div className="alerts-stat">
          <small>Precipitación registrada</small>
          <strong>
  {precipitacion != null
    ? `${precipitacion} mm/h`
    : '—'}
</strong>
        </div>

        <div className="alerts-stat">
          <small>Zonas monitoreadas</small>
          <strong>{zonas.length}</strong>
        </div>

      </div>

      <div className="alerts-timeline">

        <h4>EVOLUCIÓN DE LAS PRECIPITACIONES</h4>

        <ReactECharts
          option={grafico}
          style={{ height: 180 }}
        />

        <input
          type="range"
          min="0"
          max={Math.max(0, horas.length - 1)}
          value={hora}
          onChange={e => setHora(Number(e.target.value))}
        />

        <div className="alerts-dates">
          <span>{horas[0]?.slice(0, 10)}</span>
          <span>{horas.at(-1)?.slice(0, 10)}</span>
        </div>

      </div>


<div className="alerts-controls">

  <label>
    Consultar eventos de alerta

    <select
      value=""
      onChange={e => {
        if (e.target.value === '') return

        const evento = registros[Number(e.target.value)]

        const indice = horas.findIndex(h =>
          h.slice(0, 16) ===
          evento.envio.replace(' ', 'T').slice(0, 16)
        )

        if (indice >= 0) {
          setHora(indice)
        }
      }}
    >
      <option value="">
        Seleccionar evento registrado
      </option>

      {registros.map((n, i) => (
        <option key={i} value={i}>
          {n.envio} — Alerta {n.nivel}
        </option>
      ))}

    </select>
  </label>

</div>


<button
  className="zone-simulate-button"
  onClick={() => onVerMapa?.(hora)}
>
  📍 VISUALIZAR ALERTAS EN EL MAPA
</button>

      <h4>NOTIFICACIONES DEL ESCENARIO</h4>

      {notificaciones.length === 0 && (
        <p className="alerts-empty">
          No hay notificaciones registradas para
          esta zona y hora.
        </p>
      )}

      {notificaciones.map((n, i) => (

        <div
          className="alert-notification"
          key={i}
          style={{
            borderColor: n.nivel === 'Roja'
              ? '#f43f5e' : '#fb923c'
          }}
        >

          <h3>
            ALERTA {n.nivel.toUpperCase()}
          </h3>

          <strong>{n.nombre_zona}</strong>

          <p>{n.alerta_general_de_zona}</p>

          <div className="alerts-stats">

            <div className="alerts-stat">
              <small>Hogares</small>
              <strong>{n.hogares_en_zona}</strong>
            </div>

            <div className="alerts-stat">
              <small>Notificados</small>
              <strong style={{ color: '#34d399' }}>
                {n.hogares_notificados}
              </strong>
            </div>

            <div className="alerts-stat">
              <small>Sin autorización</small>
              <strong style={{ color: '#fb923c' }}>
                {n.hogares_sin_autorizacion}
              </strong>
            </div>

          </div>

          <p>
            Cobertura de notificación: {
              n.hogares_en_zona > 0
                ? (
                    n.hogares_notificados /
                    n.hogares_en_zona * 100
                  ).toFixed(1) + '%'
                : '—'
            }
          </p>

          <button
            className="zone-audio-button"
            onClick={() => {

              if (!('speechSynthesis' in window)) return

              window.speechSynthesis.cancel()

              const voz = new SpeechSynthesisUtterance(
                n.alerta_general_de_zona
              )

              voz.lang = 'es-CO'

              window.speechSynthesis.speak(voz)

            }}
          >
            🔊 Escuchar alerta simulada
          </button>

        </div>

      ))}

      <small className="alerts-disclaimer">
        Datos del reto. Escenario de demostración,
        no corresponde a alertas meteorológicas
        en tiempo real ni envía notificaciones reales.
      </small>

    </div>
  )
}
