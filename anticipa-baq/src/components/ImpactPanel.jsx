
import { useState, useEffect } from 'react'
import {
  Users,
  House,
  TrendingDown,
  ShieldCheck,
  Baby,
  Accessibility,
  HeartHandshake,
  Wallet
} from 'lucide-react'

import ReactECharts from 'echarts-for-react'
import './ImpactPanel.css'

export default function ImpactPanel() {

  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    fetch('/data/plan.json')
      .then(r => {
        if (!r.ok) {
          throw new Error('Error al cargar indicadores')
        }
        return r.json()
      })
      .then(setDatos)
      .catch(e => setError(e.message))
  }, [])

  if (error) {
    return <div className="impact-module">{error}</div>
  }

  if (!datos) {
    return (
      <div className="impact-module">
        Cargando indicadores de impacto...
      </div>
    )
  }

  const meta = datos.meta_fisica

  const antes = meta.criticos_antes
  const despues = antes - meta.criticos_que_bajan_de_nivel

  const formato = valor =>
    Number(valor).toLocaleString('es-CO')

  const indicadores = [
    {
      nombre: 'Personas que salen de riesgo crítico',
      valor: formato(meta.personas_que_salen_de_critico),
      Icono: Users
    },
    {
      nombre: 'Inmuebles que bajan de nivel',
      valor: formato(meta.inmuebles_que_bajan_de_nivel_total),
      Icono: House
    },
    {
      nombre: 'Reducción del riesgo agregado',
      valor: meta.riesgo_reducido_pct + '%',
      Icono: TrendingDown
    },
    {
      nombre: 'Personas que bajan de nivel de riesgo',
      valor: formato(meta.personas_que_bajan_de_nivel_total),
      Icono: ShieldCheck
    },
    {
      nombre: 'Menores que salen de riesgo crítico',
      valor: formato(meta.menores_5_que_salen_de_critico),
      Icono: Baby
    },
    {
      nombre: 'Adultos mayores que salen de crítico',
      valor: formato(meta.adultos_mayores_que_salen_de_critico),
      Icono: HeartHandshake
    },
    {
      nombre: 'Personas con discapacidad que salen de crítico',
      valor: formato(meta.discapacidad_que_salen_de_critico),
      Icono: Accessibility
    },
    {
      nombre: 'Inversión estimada en intervenciones físicas',
      valor: '$' + formato(meta.costo_total / 1000000) + ' M',
      Icono: Wallet
    }
  ]

  const grafico = {
    tooltip: { trigger: 'axis' },
    grid: {
      left: 80,
      right: 45,
      top: 15,
      bottom: 25
    },
    xAxis: {
      type: 'value',
      axisLabel: { color: '#8fb6d4' },
      splitLine: {
        lineStyle: { color: '#244766' }
      }
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: ['Antes', 'Después'],
      axisLabel: { color: '#a8cce9' }
    },
    series: [{
      type: 'bar',
      barWidth: 25,
      data: [
        {
          value: antes,
          itemStyle: { color: '#f43f5e' }
        },
        {
          value: despues,
          itemStyle: { color: '#34d399' }
        }
      ],
      label: {
        show: true,
        position: 'right',
        color: '#ffffff'
      }
    }]
  }

  return (

    <div className="impact-module">

      <header className="impact-module-header">

        <TrendingDown size={32} />

        <div>
          <h2>IMPACTO TERRITORIAL</h2>
          <p>Resultados proyectados del plan preventivo</p>
        </div>

      </header>

      <div className="impact-module-grid">

        {indicadores.map(({ nombre, valor, Icono }) => (

          <div className="impact-metric-card" key={nombre}>

            <Icono size={24} />

            <strong>{valor}</strong>

            <span>{nombre}</span>

          </div>

        ))}

      </div>

      <div className="impact-comparison">

        <h3>INMUEBLES EN RIESGO CRÍTICO</h3>

        <ReactECharts
          option={grafico}
          style={{ height: 150 }}
        />

        <div className="impact-percentage">

          <strong>
            {meta.porcentaje_criticos_que_bajan}%
          </strong>

          <span>
            Reducción proyectada de inmuebles críticos
          </span>

        </div>

      </div>

      <small className="impact-disclaimer">
        Resultados proyectados del modelo de intervención
        física. No corresponden a obras ejecutadas ni
        representan la eliminación de todo el riesgo.
      </small>

    </div>

  )
}
