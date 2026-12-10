
import { useState, useEffect } from 'react'
import { point, booleanPointInPolygon } from '@turf/turf'
import {
  Building2,
  ScanLine,
  AlertTriangle,
  MapPin
} from 'lucide-react'

import './NewProject.css'

export default function NewProject({
  amenaza,
  terreno,
  onSeleccionarTerreno
}) {

  const [material, setMaterial] = useState('Concreto')
  const [pisos, setPisos] = useState(1)
  const [personas, setPersonas] = useState(4)
  const [resultado, setResultado] = useState(null)

const [zonasGeo, setZonasGeo] = useState(null)
const [errorGeo, setErrorGeo] = useState(null)

useEffect(() => {
  fetch('/data/zonas_amenaza.geojson')
    .then(r => {
      if (!r.ok) {
        throw new Error('Error al cargar las zonas')
      }
      return r.json()
    })
    .then(setZonasGeo)
    .catch(e => setErrorGeo(e.message))
}, [])


const zonasDetectadas = terreno && zonasGeo
  ? zonasGeo.features.filter(feature => {

      const tipo = feature.geometry?.type

      if (tipo !== 'Polygon' && tipo !== 'MultiPolygon') {
        return false
      }

      return booleanPointInPolygon(
        point([
          terreno.longitud,
          terreno.latitud
        ]),
        feature
      )

    }).map(feature => feature.properties)
  : []

const nombresAmenazas = {
  inundacion: 'Inundación',
  deslizamiento: 'Deslizamiento',
  incendio_forestal: 'Incendio'
}


  
function evaluarProyecto(event) {
  event.preventDefault()

  if (!terreno || !zonasGeo || errorGeo) return

  const recomendaciones = {
    inundacion:
      'Realizar estudios hidráulicos, evaluar sistemas de drenaje y verificar la exposición a desbordamientos.',

    deslizamiento:
      'Realizar estudios geotécnicos, evaluar la estabilidad del terreno y diseñar sistemas de contención y drenaje.',

    incendio_forestal:
      'Evaluar franjas cortafuego, controlar la vegetación y garantizar rutas de evacuación.'
  }

  const amenazasUnicas = [
    ...new Set(
      zonasDetectadas.map(z => z.tipo_amenaza)
    )
  ]

  setResultado({
    material,
    pisos,
    personas,
    amenazas: zonasDetectadas,

    recomendaciones: amenazasUnicas.length > 0
      ? amenazasUnicas.map(tipo =>
          recomendaciones[tipo] ||
          'Solicitar una evaluación técnica especializada.'
        )
      : [
          'No se identificaron amenazas en los polígonos disponibles. Se recomienda verificar las condiciones del terreno mediante estudios técnicos.'
        ]
  })
}
{
    event.preventDefault()

  }

  return (
    <div className="urban-module">

      <div className="urban-header">
        <Building2 size={34} />
        <div>
          <h2>ANTICIPA URBAN</h2>
          <p>Prevención desde la planeación urbana</p>
        </div>
      </div>

      
<div className="urban-location">
  <MapPin size={18} />

  {terreno ? (
    <div>
      <strong>Ubicación seleccionada</strong>

      <p>
        Latitud: {terreno.latitud.toFixed(6)}
      </p>

      <p>
        Longitud: {terreno.longitud.toFixed(6)}
      </p>
    </div>
  ) : (
    <span>Selecciona la ubicación del proyecto</span>
  )}
</div>

<button
  className="urban-button"
  type="button"
  onClick={onSeleccionarTerreno}
>
  <MapPin size={18} />
  {terreno
    ? 'Cambiar ubicación'
    : 'Seleccionar terreno en el mapa'}
</button>

      <form
        className="urban-form"
        onSubmit={evaluarProyecto}
        onChange={() => setResultado(null)}
      >

        <label>
          Material de construcción

          <select
            value={material}
            onChange={e => setMaterial(e.target.value)}
          >
            <option>Concreto</option>
            <option>Ladrillo</option>
            <option>Madera</option>
            <option>Bahareque</option>
          </select>

        </label>

        <label>
          Número de pisos

          <input
            type="number"
            min="1"
            max="50"
            required
            value={pisos}
            onChange={e => setPisos(e.target.value)}
          />

        </label>

        <label>
          Ocupantes proyectados

          <input
            type="number"
            min="1"
            required
            value={personas}
            onChange={e => setPersonas(e.target.value)}
          />

        </label>

        
<label>
  Amenazas detectadas geográficamente

  <div className="urban-threat">

    {errorGeo ? (

      <p>{errorGeo}</p>

    ) : !zonasGeo ? (

      <p>Cargando información geográfica...</p>

    ) : !terreno ? (

      <p>Selecciona un terreno en el mapa</p>

    ) : zonasDetectadas.length > 0 ? (

      zonasDetectadas.map((z, i) => (
        <div key={i} style={{ marginBottom: '8px' }}>
          <strong>
            {nombresAmenazas[z.tipo_amenaza]
              || z.tipo_amenaza}
          </strong>

          <p>Zona: {z.id_zona}</p>

          <p>
            Nivel de amenaza: {z.nivel_amenaza ?? '—'}
          </p>
        </div>
      ))

    ) : (

      <p>
        No se detectaron zonas de amenaza
        en la ubicación seleccionada,
        según los datos disponibles.
      </p>

    )}

  </div>
</label>

        <button
          className="urban-button"
          type="submit"
          disabled={!terreno || !zonasGeo || !!errorGeo}
        >
          <ScanLine size={20} />
          Evaluar nueva construcción
        </button>

      </form>

      {resultado && (
        <div className="urban-result">

          <h3>
            <AlertTriangle size={20} />
            Evaluación técnica requerida
          </h3>

          <p>
            Construcción de {resultado.pisos} pisos
            en {resultado.material.toLowerCase()},
            para {resultado.personas} ocupantes.
          </p>

          <h4>Medida preventiva a estudiar</h4>

          
{(resultado.recomendaciones || []).map((texto, i) => (
  <p key={i}>• {texto}</p>
))}


          <small>
            Evaluación preliminar basada en la ubicación
            geográficay las amenazas identificadas por el modelo.
            No sustituye estudios técnicos ni licencias
            de construcción.
          </small>

        </div>
      )}

    </div>
  )
}
