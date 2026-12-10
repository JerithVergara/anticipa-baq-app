
import { useRef, useEffect, useState } from 'react'
import './MapViewer.css'


export default function MapViewer({
  amenaza,
  horaAlerta,
  seleccionandoTerreno,
  planPresupuestal,
  onSalirPlan,
  rol
}) {

  const mapaRef = useRef(null)
  const [cargado, setCargado] = useState(false)

  useEffect(() => {

    if (!cargado) return

    const enviarDatos = () => {

      const destino = mapaRef.current?.contentWindow

      if (!destino) return

destino.postMessage({
  tipo: 'SINCRONIZAR_ROL',
  rol: rol
}, window.location.origin)


if (
  !planPresupuestal ||
  amenaza !== 'Todas' ||
  horaAlerta != null ||
  seleccionandoTerreno
) {
  destino.postMessage({
    tipo: 'LIMPIAR_PLAN_PRESUPUESTAL'
  }, window.location.origin)
}


if (
  planPresupuestal &&
  !seleccionandoTerreno &&
  horaAlerta == null &&
  amenaza === 'Todas'
) {

  destino.postMessage({
    tipo: 'VISUALIZAR_PLAN_PRESUPUESTAL',
    plan: planPresupuestal
  }, window.location.origin)

  return
}


      if (seleccionandoTerreno) {

        destino.postMessage({
          tipo: 'CAMBIAR_AMENAZA',
          amenaza: 'Todas'
        }, window.location.origin)

        destino.postMessage({
          tipo: 'SELECCIONAR_TERRENO'
        }, window.location.origin)

      } else if (
        amenaza === 'Todas' && horaAlerta != null
      ) {

        destino.postMessage({
          tipo: 'MOSTRAR_ALERTAS',
          hora: horaAlerta
        }, window.location.origin)

      } else {

        destino.postMessage({
          tipo: 'CAMBIAR_AMENAZA',
          amenaza: amenaza
        }, window.location.origin)

      }

    }

    enviarDatos()

    const temporizador = setTimeout(enviarDatos, 2000)

    return () => clearTimeout(temporizador)

  
}, [
  amenaza,
  horaAlerta,
  cargado,
  seleccionandoTerreno,
  planPresupuestal
])


  return (

    <div className="real-map-container">

{planPresupuestal &&
  amenaza === 'Todas' &&
  horaAlerta == null &&
  !seleccionandoTerreno && (

  <div className="budget-map-overlay">

    <h3>ESCENARIO PRESUPUESTAL</h3>

    <span>Presupuesto disponible</span>

    <strong>
      ${(planPresupuestal.presupuesto / 1000000)
        .toLocaleString('es-CO')} M COP
    </strong>

    <p>
      Intervenciones financiables:
      {' '}{planPresupuestal.intervenciones}
    </p>

    <p>
      Zonas priorizadas:
      {' '}{planPresupuestal.zonas.length}
    </p>

    <p>
      Críticos restantes proyectados:
      {' '}{planPresupuestal.criticosRestantes}
    </p>

    <div className="budget-map-legend">
      <i />
      Zonas con intervenciones financiables
    </div>

    <small>
      El mapa conserva los niveles de riesgo iniciales.
    </small>

<button
  className="budget-exit-button"
  onClick={onSalirPlan}
>
  Salir del escenario presupuestal
</button>


  </div>

)}


      {seleccionandoTerreno && (
        <div className="terrain-instruction">
          📍 Haz clic en el mapa para seleccionar
          la ubicación de la nueva construcción.
        </div>
      )}

      <iframe
        ref={mapaRef}
        src="/mapa-web/index.html"
        title="Mapa interactivo ANTICIPA BAQ"
        className="real-map-frame"
        onLoad={() => setCargado(true)}
        allowFullScreen
      />

    </div>

  )
}
