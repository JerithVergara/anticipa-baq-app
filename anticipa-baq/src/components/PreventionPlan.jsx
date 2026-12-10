
import { useState, useEffect } from 'react'
import {
  ShieldCheck,
  Wallet,
  House,
  Users,
  Play,
  AlertTriangle,
  RotateCcw
} from 'lucide-react'

import './PreventionPlan.css'

const formato = numero =>
  Number(numero).toLocaleString('es-CO')

export default function PreventionPlan({ onVerMapa }) {

  const [datos, setDatos] = useState(null)
  const [error, setError] = useState(null)
  const [presupuesto, setPresupuesto] = useState(10000)
  const [simulado, setSimulado] = useState(false)

  useEffect(() => {
    fetch('/data/plan.json')
      .then(respuesta => {
        if (!respuesta.ok) {
          throw new Error('No se pudo cargar el plan')
        }
        return respuesta.json()
      })
      .then(setDatos)
      .catch(e => setError(e.message))
  }, [])

  if (error) {
    return (
      <div className="prevention-module">
        <AlertTriangle />
        <p>{error}</p>
      </div>
    )
  }

  if (!datos) {
    return (
      <div className="prevention-module">
        Cargando plan preventivo...
      </div>
    )
  }

  const pasos = datos.pasos || []

  const criticosIniciales =
    datos.meta_fisica?.criticos_antes ??
    datos.indicadores?.inmuebles_por_nivel?.['Crítico']

  const personasCriticas =
    datos.indicadores?.personas_por_nivel?.['Crítico']

  const presupuestoCOP = presupuesto * 1000000

  const costoTotal = pasos.reduce(
    (total, paso) => total + Number(paso.costo), 0
  )

  const presupuestoMaximo = Math.max(
    100,
    Math.ceil(costoTotal / 100000000) * 100
  )

  let costoUtilizado = 0
  const financiados = []

  for (const paso of pasos) {
    const costoPaso = Number(paso.costo)

    if (costoUtilizado + costoPaso > presupuestoCOP) {
      break
    }

    costoUtilizado += costoPaso
    financiados.push(paso)
  }

  const saldoDisponible = presupuestoCOP - costoUtilizado

const siguientePaso = pasos[financiados.length]

const presupuestoAdicional = siguientePaso
  ? Math.max(0, Number(siguientePaso.costo) - saldoDisponible)
  : 0
  const ultimoPaso = financiados[financiados.length - 1]

  const criticosRestantes =
    ultimoPaso?.criticos ?? criticosIniciales

  const inmueblesBeneficiados =
    criticosIniciales - criticosRestantes

  const reduccion = criticosIniciales > 0
    ? (inmueblesBeneficiados / criticosIniciales * 100).toFixed(1)
    : '0'

  return (
    <div className="prevention-module">

      <div className="prevention-header">
        <ShieldCheck size={32} />
        <div>
          <h2>PLAN DE PREVENCIÓN</h2>
          <p>Intervenciones priorizadas del modelo</p>
        </div>
      </div>

      <div className="prevention-stats">

        <div className="prevention-stat">
          <Wallet size={20} />
          <span>Costo del plan completo</span>
          <strong>
            ${formato(Math.round(costoTotal / 1000000))} M
          </strong>
        </div>

        <div className="prevention-stat">
          <House size={20} />
          <span>Inmuebles críticos</span>
          <strong>{criticosIniciales ?? '—'}</strong>
        </div>

        <div className="prevention-stat">
          <Users size={20} />
          <span>Personas en riesgo crítico</span>
          <strong>{personasCriticas ?? '—'}</strong>
        </div>

      </div>

      <div className="budget-control">

        <div className="budget-title">
          <span>Presupuesto disponible</span>
          <strong>${formato(presupuesto)} M COP</strong>
        </div>

        <input
          type="range"
          min="100"
          max={presupuestoMaximo}
          step="100"
          value={presupuesto}
          onChange={e => {
            setPresupuesto(Number(e.target.value))
            setSimulado(false)
          }}
        />

        <div className="budget-limits">
          <span>$100 M</span>
          <span>${formato(presupuestoMaximo)} M</span>
        </div>

      </div>

      <div className="prevention-table-container">

        <table className="prevention-table">

          <thead>
            <tr>
              <th>Paso</th>
              <th>Zona</th>
              <th>Intervención</th>
              <th>Costo (M COP)</th>
              <th>Estado</th>
            </tr>
          </thead>

          <tbody>
            {pasos.map((paso, index) => {

              const incluido = index < financiados.length

              return (
                <tr
                  key={paso.paso}
                  className={incluido ? 'zone-selected' : ''}
                >
                  <td>{paso.paso}</td>

                  <td className="zone-id">
                    {paso.zona}
                  </td>

                  <td>{paso.accion}</td>

                  <td>
                    ${formato(paso.costo / 1000000)}
                  </td>

                  <td style={{
                    color: incluido
                      ? '#00d9a3'
                      : '#8fb6d4'
                  }}>
                    {incluido ? 'Financiable' : 'Pendiente'}
                  </td>

                </tr>
              )
            })}
          </tbody>

        </table>

      </div>

      <div className="budget-summary">

        <span>Presupuesto utilizado</span>

        <strong>
          ${formato(costoUtilizado / 1000000)} M
          / ${formato(presupuesto)} M
        </strong>

      </div>

      <div className="budget-track">
        <div style={{
          width: `${costoUtilizado / presupuestoCOP * 100}%`,
          background: '#00d9ff'
        }} />
      </div>


<div className="budget-details">

  <div>
    <span>Intervenciones financiables</span>
    <strong>
      {financiados.length} de {pasos.length}
    </strong>
  </div>

  <div>
    <span>Saldo disponible</span>
    <strong>
      ${formato(saldoDisponible / 1000000)} M
    </strong>
  </div>

  <div>
    <span>Intervenciones pendientes</span>
    <strong>
      {pasos.length - financiados.length}
    </strong>
  </div>

</div>

{siguientePaso && (
  <div className="next-intervention">

    <h4>SIGUIENTE INTERVENCIÓN PRIORITARIA</h4>

    <p>
      Zona {siguientePaso.zona} ·
      Paso {siguientePaso.paso}
    </p>

    <strong>{siguientePaso.accion}</strong>

    <p>
      Presupuesto adicional requerido:
      ${formato(presupuestoAdicional / 1000000)} M COP
    </p>

  </div>
)}


      <div className="prevention-actions">
      
<button
  className="simulate-button"
  onClick={() => onVerMapa?.({
    presupuesto: presupuestoCOP,
    costoUtilizado,
    zonas: [...new Set(financiados.map(paso => paso.zona))],
    intervenciones: financiados.length,
    criticosRestantes,
    inmueblesBeneficiados
  })}
>
  <House size={17} />
  Visualizar plan en el mapa
</button>
        

        <button
          className="simulate-button"
          disabled={financiados.length === 0}
          onClick={() => setSimulado(true)}
        >
          <Play size={17} />
          Simular intervención
        </button>

        <button
          className="reset-button"
          onClick={() => {
            setPresupuesto(10000)
            setSimulado(false)
          }}
        >
          <RotateCcw size={17} />
          Restablecer
        </button>

      </div>

      {simulado && (
        <div className="prevention-result">




          <h3>
            <ShieldCheck size={20} />
            IMPACTO PROYECTADO
          </h3>

          <div className="result-grid">

            <div>
              <strong>{inmueblesBeneficiados}</strong>
              <span>Inmuebles que salen del nivel crítico</span>
            </div>

            <div>
              <strong>{criticosRestantes}</strong>
              <span>Inmuebles críticos restantes</span>
            </div>

            <div>
              <strong>{reduccion.replace('.', ',')}%</strong>
              <span>Reducción proyectada de críticos</span>
            </div>

          </div>

          <small>
            Intervenciones financiables: {financiados.length}.
            Proyección basada en la secuencia del modelo.
          </small>

        </div>
      )}

      <p className="prevention-note">
        Datos sintéticos del reto. Costos estimados.
        Los resultados no representan obras ejecutadas.
      </p>

    </div>
  )
}
