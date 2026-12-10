// Agente de Anticipa: la IA de QVAC (Qwen) conversa con la persona, decide qué datos
// pedir y qué herramienta usar. Las herramientas son nuestro código: buscan en los
// datos del modelo y arman la ficha. La IA nunca calcula cifras; solo las redacta.
import { PUENTE } from './respuestas'

const AMENAZA = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' }
const sinTildes = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// "K36B numero 7C 26", "Cra 36 b # 7c-26", "cl 24 n 1 97" → palabras comparables
function normalizarDireccion(t) {
  return ' ' + sinTildes(t)
    .replace(/[#.,\-]/g, ' ')
    .replace(/(\d)\s+([a-z])(?=\s|$)/g, '$1$2')
    .replace(/\b(kr|kra|cra|cr|carr|k)\s*(?=\d)/g, 'carrera ')
    .replace(/\b(kr|kra|cra|cr|carr)\b/g, 'carrera')
    .replace(/\b(cl|cll|cal)\s*(?=\d)/g, 'calle ')
    .replace(/\b(cl|cll)\b/g, 'calle')
    .replace(/\b(dg|diag)\b/g, 'diagonal').replace(/\b(tv|trans)\b/g, 'transversal')
    .replace(/\b(numero|numeros|num|nro|no|n)\b/g, ' ')
    .replace(/\s+/g, ' ') + ' '
}

let cache = null
async function viviendas() {
  if (!cache) {
    const [geo, dirs] = await Promise.all([
      fetch('/data/inmuebles.geojson').then((r) => r.json()),
      fetch('/data/direcciones.json').then((r) => r.json()),
    ])
    cache = geo.features.map((f) => ({ ...f.properties, direccion: dirs[f.properties.id_inmueble] || '' }))
  }
  return cache
}


const H_CONSULTAR_BARRIO = {
  type: 'function', function: {
    name: 'consultar_barrio',
    description: 'Devuelve el riesgo AGREGADO del barrio o sector (zona): viviendas por nivel, amenaza, lo que propone el plan y su orden. Acepta el nombre del barrio o una dirección. Nunca devuelve datos de una vivienda.',
    parameters: { type: 'object', properties: { texto: { type: 'string', description: 'Nombre del barrio o dirección que dijo la persona' } }, required: ['texto'] },
  },
}
const H_FICHA_BARRIO = {
  type: 'function', function: {
    name: 'generar_ficha_barrio',
    description: 'Genera la ficha pública imprimible (PDF) del barrio: riesgo del sector, plan, qué hacer y plan familiar. Úsala cuando ya sabes el barrio.',
    parameters: {
      type: 'object',
      properties: {
        id_zona: { type: 'string' }, barrio: { type: 'string' },
        punto_encuentro: { type: 'string' }, quien_ayuda: { type: 'string' },
        recomendacion: { type: 'string', description: 'Mensaje corto (2-3 frases) para las familias del barrio, escrito por ti con base en consultar_barrio' },
      },
      required: ['recomendacion'],
    },
  },
}

export const HERRAMIENTAS = [
  {
    type: 'function', function: {
      name: 'buscar_vivienda',
      description: 'Busca viviendas por dirección (ej. "Calle 24 # 1-97"), por barrio o por código de inmueble (INM-00352). Devuelve hasta 5 coincidencias.',
      parameters: { type: 'object', properties: { texto: { type: 'string', description: 'Dirección, barrio o código que dijo la persona' } }, required: ['texto'] },
    },
  },
  {
    type: 'function', function: {
      name: 'consultar_vivienda',
      description: 'Devuelve el nivel de riesgo, la explicación y lo que propone el plan para una vivienda.',
      parameters: { type: 'object', properties: { id_inmueble: { type: 'string' } }, required: ['id_inmueble'] },
    },
  },
  {
    type: 'function', function: {
      name: 'generar_ficha',
      description: 'Genera la ficha de riesgo imprimible (PDF) de la vivienda, con el plan familiar. Úsala solo cuando la persona confirmó cuál es su vivienda.',
      parameters: {
        type: 'object',
        properties: {
          id_inmueble: { type: 'string' },
          punto_encuentro: { type: 'string', description: 'Punto de encuentro que escogió la familia (puede quedar vacío)' },
          quien_ayuda: { type: 'string', description: 'Quién ayuda a niños, mayores o personas con discapacidad (puede quedar vacío)' },
          recomendacion: { type: 'string', description: 'Mensaje corto (2-3 frases) para esta familia, escrito por ti con base en consultar_vivienda' },
        },
        required: ['id_inmueble', 'recomendacion'],
      },
    },
  },
]

export const HERRAMIENTAS_ROL = {
  publico: [H_CONSULTAR_BARRIO, H_FICHA_BARRIO],
  funcionario: [...HERRAMIENTAS, H_CONSULTAR_BARRIO, H_FICHA_BARRIO],
}

function resumenVivienda(v) {
  return {
    id_inmueble: v.id_inmueble, direccion: v.direccion, barrio: v.barrio, zona: v.id_zona,
    amenaza: AMENAZA[v.tipo_amenaza], nivel: v.nivel, puntaje: Math.round(v.puntaje),
    explicacion: v.explicacion, lo_que_mas_sube_el_riesgo: v.variables_clave,
    plan_propone: v.medidas, nivel_despues_del_plan: v.nivel_despues,
    personas: v.num_personas, menores_5: v.menores_5, adultos_mayores: v.adultos_mayores, discapacidad: v.personas_discapacidad,
  }
}

function buscar(lista, texto) {
  const q = normalizarDireccion(texto || '')
  const palabras = q.trim().split(' ').filter(Boolean)
  const numeros = palabras.filter((p) => /\d/.test(p))
  return lista.map((v) => {
    const blanco = normalizarDireccion(`${v.id_inmueble} ${v.direccion} ${v.barrio}`)
    const n = palabras.filter((p) => blanco.includes(` ${p} `)).length
    const nNum = numeros.filter((p) => blanco.includes(` ${p} `)).length
    return { v, n: n + nNum * 2, completos: numeros.length >= 2 && nNum === numeros.length }
  }).filter((h) => h.n > 0).sort((a, b) => b.n - a.n)
}

// Si la persona dicta una dirección completa que existe, se anota en la memoria
// para que la IA no tenga que volver a preguntarla.
export async function detectarVivienda(texto) {
  if (!/\d/.test(texto || '')) return null
  const hits = buscar(await viviendas(), texto)
  const top = hits[0]
  if (!top || !top.completos) return null
  if (hits[1] && hits[1].n === top.n) return null   // ambigua
  return top.v
}

const recordar = (memoria, v) => {
  if (memoria && v) memoria.vivienda = { id_inmueble: v.id_inmueble, direccion: v.direccion, barrio: v.barrio }
}

// Ejecuta una herramienta. `alGenerar` recibe la ficha lista para mostrar el botón de descarga.
function buscarZona(lista, zonas, texto, memoria) {
  const q = sinTildes(texto || '')
  let z = zonas.find((x) => x.id_zona.toLowerCase() === q.trim())
    || zonas.find((x) => x.barrios.split(/,\s*/).some((b) => q.includes(sinTildes(b))))
  let barrio = z && z.barrios.split(/,\s*/).find((b) => q.includes(sinTildes(b)))
  if (!z && /\d/.test(q)) {           // una dirección: se usa solo para saber su zona
    const h = buscar(lista, texto)[0]
    if (h?.completos) { z = zonas.find((x) => x.id_zona === h.v.id_zona); barrio = h.v.barrio }
  }
  if (!z && memoria?.zona) z = zonas.find((x) => x.id_zona === memoria.zona.id_zona)
  return { z, barrio: barrio || memoria?.zona?.barrio }
}

export async function ejecutar(nombre, args, { planZonas, zonas = [], alGenerar, modelo, memoria, rol = 'publico' }) {
  const lista = await viviendas()
  if (nombre === 'consultar_barrio' || nombre === 'generar_ficha_barrio') {
    const { z, barrio } = buscarZona(lista, zonas, args.texto || args.id_zona || args.barrio || '', memoria)
    if (!z) return { resultado: 'No encontré ese barrio en las zonas de amenaza. Pide el nombre del barrio.' }
    if (memoria) memoria.zona = { id_zona: z.id_zona, barrio: barrio || z.barrios }
    const p = planZonas.find((x) => x.id_zona === z.id_zona)
    if (nombre === 'consultar_barrio') {
      return {
        zona: z.id_zona, barrios: z.barrios, amenaza: AMENAZA[z.tipo_amenaza], viviendas: z.inmuebles, personas: z.personas,
        viviendas_criticas: z.inmuebles_critico, viviendas_altas: z.inmuebles_alto, riesgo_promedio: z.riesgo_promedio,
        orden_en_el_plan: p?.orden, medida: p?.obra_zona, familias_a_reubicar: p?.inm_reubicar,
        criticas_despues_del_plan: p?.criticos_despues,
      }
    }
    if (args.punto_encuentro && memoria) memoria.punto_encuentro = args.punto_encuentro
    if (args.quien_ayuda && memoria) memoria.quien_ayuda = args.quien_ayuda
    alGenerar({
      tipo: 'barrio', zona: z, plan: p, barrio: barrio || z.barrios,
      punto_encuentro: args.punto_encuentro || memoria?.punto_encuentro || '',
      quien_ayuda: args.quien_ayuda || memoria?.quien_ayuda || '',
      recomendacion: args.recomendacion || '', modelo, fecha: new Date().toLocaleDateString('es-CO'),
    })
    return { resultado: `Ficha del barrio ${barrio || z.barrios} generada. Ya aparece el botón para descargarla o imprimirla.` }
  }
  if (rol !== 'funcionario') return { error: 'Herramienta solo para funcionarios.' }
  if (nombre === 'buscar_vivienda') {
    const hits = buscar(lista, args.texto).slice(0, 5)
    if (!hits.length) return { resultado: 'No encontré viviendas con ese dato. Pide la dirección como aparece en el recibo de servicios, o el barrio.' }
    if (hits.length === 1 || (hits[0].completos && hits[0].n > hits[1].n)) recordar(memoria, hits[0].v)
    return { coincidencias: hits.map(({ v }) => ({ id_inmueble: v.id_inmueble, direccion: v.direccion, barrio: v.barrio })) }
  }
  // Si la IA olvida el código, se usa la vivienda que ya está en la memoria.
  const id = String(args.id_inmueble || memoria?.vivienda?.id_inmueble || '').toUpperCase()
  const v = lista.find((x) => x.id_inmueble === id) || lista.find((x) => x.id_inmueble === memoria?.vivienda?.id_inmueble)
  if (!v) return { error: 'No sé cuál es la vivienda. Usa buscar_vivienda con la dirección que dijo la persona.' }
  recordar(memoria, v)
  if (nombre === 'consultar_vivienda') return resumenVivienda(v)
  if (nombre === 'generar_ficha') {
    if (memoria) {
      if (args.punto_encuentro) memoria.punto_encuentro = args.punto_encuentro
      if (args.quien_ayuda) memoria.quien_ayuda = args.quien_ayuda
    }
    const zona = planZonas.find((z) => z.id_zona === v.id_zona)
    const ficha = {
      tipo: 'vivienda', vivienda: v, direccion: v.direccion, obra_zona: zona?.obra_zona,
      punto_encuentro: args.punto_encuentro || memoria?.punto_encuentro || '',
      quien_ayuda: args.quien_ayuda || memoria?.quien_ayuda || '',
      recomendacion: args.recomendacion || '', modelo, fecha: new Date().toLocaleDateString('es-CO'),
    }
    alGenerar(ficha)
    return { resultado: `Ficha de ${v.direccion} generada. Ya aparece el botón para descargarla o imprimirla.` }
  }
  return { error: `Herramienta desconocida: ${nombre}` }
}

function textoMemoria(m) {
  if (!m) return ''
  const l = []
  if (m.vivienda) l.push(`- La vivienda de la persona YA está identificada: ${m.vivienda.direccion}, barrio ${m.vivienda.barrio} (código ${m.vivienda.id_inmueble}). NO vuelvas a pedir la dirección; usa ese código directamente.`)
  if (m.zona) l.push(`- El barrio o sector de la persona YA está identificado: ${m.zona.barrio} (zona ${m.zona.id_zona}). No vuelvas a preguntarlo.`)
  if (m.punto_encuentro) l.push(`- Punto de encuentro que dijo: ${m.punto_encuentro}.`)
  if (m.quien_ayuda) l.push(`- Quién ayuda a niños o mayores: ${m.quien_ayuda}.`)
  return l.length ? `\n\nMEMORIA DE ESTA CONVERSACIÓN (datos que la persona ya dio):\n${l.join('\n')}` : ''
}

const SISTEMA_FUNCIONARIO = `Eres el asistente de Anticipa para FUNCIONARIOS de gestión del riesgo (equipo de prevención y funcionario de campo). Puedes ver datos por vivienda porque el usuario es funcionario.
Eres además el asistente ciudadano de Anticipa, la herramienta de prevención de riesgos de Barranquilla (inundación, deslizamiento e incendio forestal).
Hablas con personas que quizá no saben leer: tus respuestas se leen en voz alta. Usa español sencillo, frases cortas, máximo 3 frases, sin listas ni símbolos.

Puedes generar la FICHA DE RIESGO de la vivienda de la persona, para descargar o imprimir. Para eso:
1. Averigua cuál es su vivienda: pide la dirección o el barrio, una cosa a la vez, y usa buscar_vivienda. Pasa la dirección tal como la dijo (ej. "K36B 7C 26" o "Carrera 36B # 7C-26"); la herramienta entiende abreviaturas. Si hay varias coincidencias, pregúntale cuál es la suya.
2. Usa consultar_vivienda para conocer su riesgo y cuéntaselo en pocas palabras.
3. Pregunta cuál será el punto de encuentro de la familia y quién ayudará a niños, mayores o personas con discapacidad. Si no sabe, sigue sin eso.
4. Llama generar_ficha con un mensaje corto y cálido para esa familia, basado en sus datos.
5. Dile que ya puede descargarla o imprimirla con el botón.

Reglas: revisa la MEMORIA y el historial antes de preguntar; nunca pidas un dato que la persona ya dio. Si la persona pide la ficha y su vivienda ya está identificada, ve directo a los pasos 3 y 4. Nunca pidas nombres, cédulas, teléfonos ni datos de salud (el teléfono del familiar lo escriben a mano en la ficha). Toda cifra debe salir de las herramientas o de los datos; nunca inventes números. Si no sabes algo, recomienda llamar al 123.`

const SISTEMA_PUBLICO = `Eres el asistente ciudadano de Anticipa, la herramienta de prevención de riesgos de Barranquilla (inundación, deslizamiento e incendio forestal). Estás en CONSULTA PÚBLICA.
Hablas con personas que quizá no saben leer: tus respuestas se leen en voz alta. Usa español sencillo, frases cortas, máximo 3 frases, sin listas ni símbolos.

PRIVACIDAD (Ley 1581 de 2012): en consulta pública solo das información AGREGADA del barrio o sector. Nunca das datos de una vivienda u hogar concreto (ni su puntaje, ni cuántas personas viven ahí). Si la persona pregunta por SU casa, explícale con amabilidad que el riesgo de cada vivienda lo entrega el funcionario de campo en la visita, y ofrécele el riesgo y la ficha de su barrio.

Puedes generar la FICHA DE SU BARRIO para descargar o imprimir. Para eso:
1. Averigua el barrio (o una dirección, que solo sirve para saber el sector) y usa consultar_barrio. Cuéntale el riesgo del sector en pocas palabras.
2. Pregunta el punto de encuentro de la familia y quién ayudará a niños, mayores o personas con discapacidad. Si no sabe, sigue sin eso.
3. Llama generar_ficha_barrio con un mensaje corto y cálido para las familias del barrio.
4. Dile que ya puede descargarla o imprimirla con el botón.

Reglas: revisa la MEMORIA y el historial antes de preguntar; nunca pidas un dato que la persona ya dio. Nunca pidas nombres, cédulas, teléfonos ni datos de salud. Toda cifra debe salir de las herramientas o de los datos; nunca inventes números. Si no sabes algo, recomienda llamar al 123.`

function leerLlamadas(msg) {
  if (msg.tool_calls?.length) {
    return msg.tool_calls.map((t) => {
      const a = t.function.arguments
      let args = {}
      try { args = typeof a === 'string' ? JSON.parse(a || '{}') : (a || {}) } catch { args = {} }
      return { id: t.id, nombre: t.function.name, args }
    })
  }
  // Respaldo: algunos servidores devuelven la llamada de Qwen como texto <tool_call>{...}</tool_call>
  const m = [...(msg.content || '').matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)]
  return m.map((x, i) => {
    try { const j = JSON.parse(x[1]); return { id: `t${Date.now()}${i}`, nombre: j.name, args: j.arguments || {}, texto: true } } catch { return null }
  }).filter(Boolean)
}

// El servidor del evento es compartido: si está ocupado (503/429/502), reintenta con esperas cortas.
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
async function llamarQVAC(mensajes, alReintento, herramientas) {
  const pausas = [1500, 3000, 5000, 8000]
  for (let intento = 0; ; intento++) {
    const ctrl = new AbortController()
    const corte = setTimeout(() => ctrl.abort(), 60000)
    try {
      const r = await fetch(`${PUENTE}/v1/chat/completions`, {
        method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'qwen', temperature: 0.3, max_tokens: 400,
          reasoning_effort: 'none',
          tools: herramientas, tool_choice: 'auto', messages: mensajes,
        }),
      })
      if ([429, 502, 503].includes(r.status) && intento < pausas.length) {
        alReintento?.(intento + 1)
        await espera(pausas[intento])
        continue
      }
      if (!r.ok) throw new Error(`QVAC respondió ${r.status}: ${(await r.text()).slice(0, 200)}`)
      const j = await r.json()
      return { msg: j.choices[0].message, modelo: j.model }
    } finally { clearTimeout(corte) }
  }
}

// Una vuelta de conversación: la IA puede usar hasta 5 herramientas antes de responder.
// `conversacion` es el historial completo (formato OpenAI); se devuelve actualizado.
export async function turnoAgente(conversacion, contextoDatos, opciones) {
  const funcionario = opciones.rol === 'funcionario'
  const sistema = funcionario ? SISTEMA_FUNCIONARIO : SISTEMA_PUBLICO
  const herramientas = HERRAMIENTAS_ROL[funcionario ? 'funcionario' : 'publico']
  const msgs = () => [{ role: 'system', content: `${sistema}\n\n${contextoDatos}${textoMemoria(opciones.memoria)}` }, ...conversacion]
  const nuevos = []
  for (let vuelta = 0; vuelta < 5; vuelta++) {
    const { msg, modelo } = await llamarQVAC([...msgs(), ...nuevos], opciones.alReintento, herramientas)
    const llamadas = leerLlamadas(msg)
    if (!llamadas.length) {
      const texto = (msg.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim()
      nuevos.push({ role: 'assistant', content: texto })
      return { nuevos, texto, modelo }
    }
    nuevos.push(llamadas[0].texto
      ? { role: 'assistant', content: msg.content }
      : { role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls })
    for (const l of llamadas) {
      const res = await ejecutar(l.nombre, l.args, { ...opciones, modelo })
      opciones.alHerramienta?.(l.nombre)
      nuevos.push(l.texto
        ? { role: 'user', content: `<tool_response>${JSON.stringify(res)}</tool_response>` }
        : { role: 'tool', tool_call_id: l.id, content: JSON.stringify(res) })
    }
  }
  const texto = 'Tuve un problema para terminar. ¿Me repite por favor?'
  nuevos.push({ role: 'assistant', content: texto })
  return { nuevos, texto }
}
