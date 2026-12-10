// Ficha de riesgo de la vivienda (2 páginas A4): la arma la IA con la herramienta
// generar_ficha; aquí solo se le da forma y se descarga o imprime.
import html2pdf from 'html2pdf.js'

const COLOR = { 'Crítico': '#b91c1c', Alto: '#ea580c', Medio: '#ca8a04', Bajo: '#15803d' }
const FONDO = { 'Crítico': '#fde8e8', Alto: '#ffedd5', Medio: '#fef9c3', Bajo: '#dcfce7' }
const AMENAZA = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' }

const QUE_HACER = {
  inundacion: {
    antes: ['Tenga lista la maleta de emergencia (ver lista abajo).', 'Suba a un lugar alto documentos, medicamentos y aparatos eléctricos.', 'No bote basura al arroyo ni a los sumideros: se tapan y el agua sube más rápido.', 'Acuerde con su familia un punto de encuentro y quién ayuda a niños, mayores y personas con discapacidad.'],
    durante: ['Nunca cruce un arroyo a pie ni en vehículo: 30 cm de agua en movimiento pueden arrastrar a una persona.', 'Corte la electricidad si el agua entra a la casa.', 'Si el agua sigue subiendo, salga hacia un lugar alto. No espere a que llegue a las rodillas.', 'Aléjese de cables y postes caídos.'],
    despues: ['No regrese hasta que las autoridades lo indiquen.', 'No consuma agua ni alimentos que tocaron el agua de la inundación.', 'Revise grietas en paredes y piso antes de volver a ocupar la vivienda.', 'Reporte los daños a la oficina de gestión del riesgo.'],
  },
  deslizamiento: {
    antes: ['Tenga lista la maleta de emergencia (ver lista abajo).', 'Fíjese en grietas nuevas en paredes, pisos o en el terreno, y en postes o árboles inclinados.', 'No bote agua ni basura en la ladera y mantenga limpios los desagües.', 'Acuerde con su familia un punto de encuentro y quién ayuda a niños, mayores y personas con discapacidad.'],
    durante: ['Si escucha ruidos fuertes en la loma o ve que el terreno se mueve, salga de inmediato.', 'Aléjese de la ladera hacia una zona plana y firme.', 'No se quede a recoger objetos.', 'Aléjese de cables y postes caídos.'],
    despues: ['No regrese hasta que las autoridades revisen la vivienda.', 'Manténgase lejos del área del deslizamiento: puede volver a moverse.', 'Revise grietas en paredes y piso antes de volver a ocupar la vivienda.', 'Reporte los daños a la oficina de gestión del riesgo.'],
  },
  incendio_forestal: {
    antes: ['Tenga lista la maleta de emergencia (ver lista abajo).', 'No queme basura ni maleza y limpie el pasto seco alrededor de la casa.', 'Tenga a mano baldes de agua o una manguera.', 'Acuerde con su familia un punto de encuentro y quién ayuda a niños, mayores y personas con discapacidad.'],
    durante: ['Llame al 119 (Bomberos) apenas vea humo o fuego.', 'Salga en dirección contraria al humo y al viento.', 'Cubra nariz y boca con un trapo húmedo.', 'No intente apagar un incendio grande por su cuenta.'],
    despues: ['No regrese hasta que los bomberos lo indiquen.', 'Cuidado con brasas y troncos calientes.', 'Revise techos y paredes antes de volver a ocupar la vivienda.', 'Reporte los daños a la oficina de gestión del riesgo.'],
  },
}
const MALETA = ['Agua: 3 litros por persona', 'Comida que no se dañe', 'Medicamentos', 'Documentos en bolsa plástica', 'Linterna y pilas', 'Pito', 'Botiquín', 'Batería para el celular', 'Ropa y cobija', 'Lo que necesiten niños y mayores']

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function propuesta(v, obraZona) {
  const m = v.medidas.split(/,\s*/)
  const t = []
  if (m.includes('reubicar')) t.push('<b>Reubicación de la vivienda a un lugar seguro.</b> La oficina de gestión del riesgo le informará los pasos.')
  if (m.includes('mitigar') && obraZona) t.push(`<b>Obra en su sector:</b> ${esc(obraZona)}.`)
  if (m.includes('mejorar')) t.push('<b>Mejoramiento de la vivienda</b> (estructura o materiales) para que resista mejor.')
  if (m.includes('vigilar')) t.push('<b>Visita técnica</b> de la oficina de gestión del riesgo para revisar la vivienda.')
  if (m.includes('comunicar')) t.push('<b>Alertas por lluvia y simulacro</b> en su sector.')
  return t.map((x) => `<p>${x}</p>`).join('')
}

function variables(v) {
  const items = (v.variables_clave || '').split(';').map((s) => s.trim().match(/^(.*)\(\+(\d+)\)$/)).filter(Boolean)
    .map((m) => [m[1].trim(), Number(m[2])])
  const max = Math.max(...items.map((i) => i[1]), 1)
  return items.map(([n, p]) => `<div class="var"><span>${esc(n.charAt(0).toUpperCase() + n.slice(1))}</span><i style="width:${(p / max) * 100}%;background:${COLOR[v.nivel]}"></i><b>+${p}</b></div>`).join('')
}

export function htmlFicha(f) {
  const v = f.vivienda
  const c = COLOR[v.nivel] || '#334155'
  const q = QUE_HACER[v.tipo_amenaza] || QUE_HACER.inundacion
  const encabezado = `<header><div><h1>Anticipa BAQ</h1><small>Ficha de riesgo de su vivienda · Prevención del riesgo</small></div>
    <div class="der">Inmueble <b>${esc(v.id_inmueble)}</b><br>${esc(f.direccion)}<br>${esc(v.barrio)} · ${esc(v.localidad)}<br>Zona ${esc(v.id_zona)}</div></header>`
  const lista = (xs) => `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
  return `<div class="ficha">
<section class="pag">${encabezado}
  <div class="nivel" style="background:${FONDO[v.nivel]}"><div class="sello" style="background:${c}">${esc(v.nivel.toUpperCase())}<small>Riesgo ${Math.round(v.puntaje)} de 100</small></div>
    <div><b>Amenaza principal: ${AMENAZA[v.tipo_amenaza]}.</b><br>${v.nivel === 'Crítico' || v.nivel === 'Alto' ? 'Su vivienda está entre las de mayor riesgo del sector y es prioridad para la oficina de gestión del riesgo.' : 'Su vivienda tiene un riesgo moderado o bajo, pero es importante estar preparados.'}</div></div>
  <h2>¿Por qué?</h2><p>${esc(v.explicacion)}</p>
  <p class="gris">Lo que más sube el riesgo de su vivienda (puntos):</p>${variables(v)}
  <h2>Lo que propone el plan de prevención</h2><div class="caja">${propuesta(v, f.obra_zona)}</div>
  ${f.recomendacion ? `<h2>Mensaje para su familia</h2><div class="caja ia">${esc(f.recomendacion)}<small>Redactado por la IA de QVAC (${esc(f.modelo || 'Qwen')}) con los datos de Anticipa.</small></div>` : ''}
  <h2>Alertas por lluvia</h2><div class="caja"><span class="al" style="background:#ca8a04">AMARILLA</span> esté atento · <span class="al" style="background:#ea580c">NARANJA</span> prepárese para salir · <span class="al" style="background:#b91c1c">ROJA</span> vaya al punto de encuentro.<br>Los mensajes llegan a quienes lo autorizaron; puede autorizarlo en la visita.</div>
  <div class="caja"><b>Líneas de emergencia</b><div class="tels"><div><b>123</b> Línea única de emergencias</div><div><b>119</b> Bomberos</div><div><b>132</b> Cruz Roja</div><div><b>144</b> Defensa Civil</div></div>
  <p>Punto de encuentro: <span class="linea">${esc(f.punto_encuentro || '')}</span></p></div>
  <footer>Al respaldo: qué hacer antes, durante y después de un${v.tipo_amenaza === 'inundacion' ? 'a' : ''} ${AMENAZA[v.tipo_amenaza]}.</footer>
</section>
<section class="pag">${encabezado}
  <h2>Qué hacer en caso de ${AMENAZA[v.tipo_amenaza]}</h2>
  <div class="tres"><div class="caja"><b>Antes</b>${lista(q.antes)}</div><div class="caja"><b>Durante</b>${lista(q.durante)}</div><div class="caja"><b>Después</b>${lista(q.despues)}</div></div>
  <h2>Maleta de emergencia</h2><div class="caja maleta">${lista(MALETA)}</div>
  <h2>Mi plan familiar</h2><div class="caja plan">
    <p>Punto de encuentro: <span class="linea">${esc(f.punto_encuentro || '')}</span></p>
    <p>Quién ayuda a niños, mayores o personas con discapacidad: <span class="linea">${esc(f.quien_ayuda || '')}</span></p>
    <p>Teléfono de un familiar fuera del barrio: <span class="linea"></span></p></div>
  <footer>Anticipa BAQ · El nivel combina la amenaza del sitio, el estado de la vivienda, las condiciones del hogar y el número de personas. No incluye datos personales. Generada el ${esc(f.fecha)}. Datos de demostración (sample sintético del reto).</footer>
</section></div>`
}

// Nivel del sector a partir de datos agregados (sin datos de hogares).
export function nivelZona(z) {
  if (z.riesgo_promedio >= 31 || z.inmuebles_critico >= 10) return 'Alto'
  if (z.riesgo_promedio >= 26) return 'Medio'
  return 'Bajo'
}

// Ficha PÚBLICA del barrio: solo cifras agregadas de la zona, nunca de una vivienda.
export function htmlFichaBarrio(f) {
  const z = f.zona, p = f.plan || {}
  const nivel = nivelZona(z)
  const c = COLOR[nivel]
  const q = QUE_HACER[z.tipo_amenaza] || QUE_HACER.inundacion
  const lista = (xs) => `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
  const encabezado = `<header><div><h1>Anticipa BAQ</h1><small>Ficha de riesgo de su barrio · Prevención del riesgo</small></div>
    <div class="der">Barrio <b>${esc(f.barrio || z.barrios)}</b><br>${esc(z.localidad || '')}<br>Zona ${esc(z.id_zona)}</div></header>`
  const medidas = [
    p.obra_zona && `<b>Obra en el sector:</b> ${esc(p.obra_zona)}.`,
    p.inm_reubicar && `<b>Reubicación</b> de ${p.inm_reubicar} viviendas en mayor peligro, con acompañamiento de la oficina de gestión del riesgo.`,
    p.inm_mejorar && `<b>Mejoramiento</b> de ${p.inm_mejorar} viviendas en estado o material precario.`,
    p.inm_vigilar && `<b>Visitas técnicas</b> a ${p.inm_vigilar} construcciones nuevas.`,
    p.inm_comunicar && `<b>Alertas por lluvia y simulacro</b> para ${p.inm_comunicar} viviendas del sector.`,
  ].filter(Boolean).map((x) => `<p>${x}</p>`).join('')
  return `<div class="ficha">
<section class="pag">${encabezado}
  <div class="nivel" style="background:${FONDO[nivel]}"><div class="sello" style="background:${c}">${nivel.toUpperCase()}<small>Riesgo del sector</small></div>
    <div><b>Amenaza principal: ${AMENAZA[z.tipo_amenaza]}.</b><br>${p.orden ? `Este sector es el número ${p.orden} en el orden de atención del plan de prevención.` : ''}</div></div>
  <h2>El sector en cifras</h2>
  <div class="caja"><div class="tels">
    <div><b>${z.inmuebles}</b> viviendas en zona de amenaza</div><div><b>${z.personas}</b> personas</div>
    <div><b style="color:${COLOR['Crítico']}">${z.inmuebles_critico}</b> viviendas en riesgo crítico</div><div><b style="color:${COLOR.Alto}">${z.inmuebles_alto}</b> en riesgo alto</div>
  </div><p class="gris">Cifras agregadas de toda la zona. No incluye datos de ningún hogar.</p></div>
  <h2>Lo que propone el plan de prevención</h2><div class="caja">${medidas}${p.criticos_antes != null ? `<p>Con el plan, las viviendas en riesgo crítico del sector pasan de <b>${p.criticos_antes}</b> a <b>${p.criticos_despues}</b>.</p>` : ''}</div>
  ${f.recomendacion ? `<h2>Mensaje para su familia</h2><div class="caja ia">${esc(f.recomendacion)}<small>Redactado por la IA de QVAC (${esc(f.modelo || 'Qwen')}) con los datos de Anticipa.</small></div>` : ''}
  <h2>Alertas por lluvia</h2><div class="caja"><span class="al" style="background:#ca8a04">AMARILLA</span> esté atento · <span class="al" style="background:#ea580c">NARANJA</span> prepárese para salir · <span class="al" style="background:#b91c1c">ROJA</span> vaya al punto de encuentro.</div>
  <div class="caja"><b>Líneas de emergencia</b><div class="tels"><div><b>123</b> Línea única de emergencias</div><div><b>119</b> Bomberos</div><div><b>132</b> Cruz Roja</div><div><b>144</b> Defensa Civil</div></div>
  <p>Punto de encuentro: <span class="linea">${esc(f.punto_encuentro || '')}</span></p></div>
  <footer>Si quiere conocer el riesgo de su vivienda, el funcionario de campo le entrega la ficha de la vivienda en la visita.</footer>
</section>
<section class="pag">${encabezado}
  <h2>Qué hacer en caso de ${AMENAZA[z.tipo_amenaza]}</h2>
  <div class="tres"><div class="caja"><b>Antes</b>${lista(q.antes)}</div><div class="caja"><b>Durante</b>${lista(q.durante)}</div><div class="caja"><b>Después</b>${lista(q.despues)}</div></div>
  <h2>Maleta de emergencia</h2><div class="caja maleta">${lista(MALETA)}</div>
  <h2>Mi plan familiar</h2><div class="caja plan">
    <p>Punto de encuentro: <span class="linea">${esc(f.punto_encuentro || '')}</span></p>
    <p>Quién ayuda a niños, mayores o personas con discapacidad: <span class="linea">${esc(f.quien_ayuda || '')}</span></p>
    <p>Teléfono de un familiar fuera del barrio: <span class="linea"></span></p></div>
  <footer>Anticipa BAQ · Ficha pública con información agregada por zona (Ley 1581 de 2012). Generada el ${esc(f.fecha)}. Datos de demostración (sample sintético del reto).</footer>
</section></div>`
}

const htmlDe = (f) => (f.tipo === 'barrio' ? htmlFichaBarrio(f) : htmlFicha(f))
const nombreArchivo = (f) => (f.tipo === 'barrio' ? `Ficha_barrio_${f.zona.id_zona}` : `Ficha_${f.vivienda.id_inmueble}`)

const CSS = `
.ficha{font-family:'Segoe UI',Arial,sans-serif;color:#0f172a;font-size:12.5px;line-height:1.45}
.ficha .pag{width:794px;height:1121px;padding:46px 54px;box-sizing:border-box;background:#fff;position:relative;overflow:hidden}
.ficha header{display:flex;justify-content:space-between;border-bottom:1.5px solid #0f172a;padding-bottom:12px;margin-bottom:18px}
.ficha h1{margin:0;font-size:22px}.ficha header small{color:#64748b;font-size:11px}
.ficha .der{text-align:right;font-size:11px;color:#334155}
.ficha .nivel{display:flex;gap:18px;align-items:center;padding:16px 18px;border-radius:8px;margin-bottom:8px}
.ficha .sello{color:#fff;border-radius:6px;padding:12px 16px;font-size:24px;font-weight:800;text-align:center;line-height:1.1}
.ficha .sello small{display:block;font-size:10.5px;font-weight:500;margin-top:4px}
.ficha h2{font-size:13.5px;text-transform:uppercase;letter-spacing:.5px;margin:18px 0 7px}
.ficha p{margin:4px 0}.ficha .gris{color:#64748b;font-size:11.5px;margin-top:8px}
.ficha .var{display:grid;grid-template-columns:200px 1fr 34px;gap:10px;align-items:center;margin:4px 0}
.ficha .var i{display:block;height:8px;border-radius:4px}.ficha .var b{text-align:right;font-size:11px}
.ficha .caja{border:1px solid #cbd5e1;border-radius:7px;padding:10px 13px;margin-bottom:8px}
.ficha .caja.ia{border-left:4px solid #0284c7;background:#f0f9ff}.ficha .caja.ia small{display:block;color:#0369a1;margin-top:6px;font-size:10px}
.ficha .al{color:#fff;font-weight:700;padding:2px 6px;border-radius:3px;font-size:11px}
.ficha .tels{display:grid;grid-template-columns:1fr 1fr;gap:4px 20px;margin:8px 0}.ficha .tels b{font-size:17px;margin-right:10px}
.ficha .linea{display:inline-block;min-width:260px;border-bottom:1px dashed #94a3b8;font-weight:600}
.ficha footer{position:absolute;left:54px;right:54px;bottom:34px;border-top:1px solid #cbd5e1;padding-top:7px;font-size:10px;color:#64748b}
.ficha .tres{display:grid;grid-template-columns:repeat(3,1fr);gap:9px}.ficha ul{margin:6px 0 0;padding-left:17px}.ficha li{margin-bottom:5px}
.ficha .maleta ul{columns:2}.ficha .plan p{margin:12px 0}`

function montar(f) {
  const cont = document.createElement('div')
  cont.innerHTML = `<style>${CSS}</style>${htmlDe(f)}`
  return cont
}

export async function descargarFicha(f) {
  const el = montar(f)
  el.style.cssText = 'position:fixed;left:-10000px;top:0'
  document.body.appendChild(el)
  try {
    await html2pdf().set({
      margin: 0, filename: `${nombreArchivo(f)}.pdf`,
      image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2 },
      jsPDF: { unit: 'px', format: [794, 1122], hotfixes: ['px_scaling'] },
      pagebreak: { mode: [] },
    }).from(el.querySelector('.ficha')).save()
  } finally { el.remove() }
}

export function imprimirFicha(f) {
  const w = window.open('', '_blank', 'width=900,height=1000')
  w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(nombreArchivo(f))}</title>
    <style>${CSS}@page{size:A4;margin:0}body{margin:0}.ficha .pag{page-break-after:always;width:210mm;height:297mm}</style></head>
    <body>${htmlDe(f)}<script>onload=()=>{print()}<\/script></body></html>`)
  w.document.close()
}
