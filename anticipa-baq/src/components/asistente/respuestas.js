// Respuestas del asistente. Regla del equipo: las cifras salen de nuestros datos,
// la IA (QVAC) solo redacta. Si QVAC no responde, se usan estas plantillas.
// En desarrollo (npm run dev, puerto 5173) el puente está en localhost:8787.
// Publicado (Render o el propio puente) la página y el puente comparten dirección.
export const PUENTE = import.meta.env.VITE_PUENTE ?? (['5173', '4173'].includes(window.location.port) ? 'http://localhost:8787' : '')

const AMENAZA = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' };
const fmt = (n) => Number(n).toLocaleString('es-CO');
const millones = (c) => `${fmt(Math.round(c / 1e6))} millones de pesos`;

export async function cargarDatos() {
  const leer = (f) => fetch(`/data/${f}`).then((r) => r.json());
  const [plan, zonas, planZonas, alertas] = await Promise.all([
    leer('plan.json'), leer('zonas_publico.json'), leer('plan_zonas.json'), leer('alertas.json'),
  ]);
  return { plan, zonas, planZonas, alertas };
}

const QUE_HACER = {
  inundacion: 'Antes: tenga a mano documentos y medicinas en una bolsa plástica y limpie desagües. Durante: suba a un lugar alto, desconecte la luz y no cruce corrientes de agua. Después: no regrese hasta que las autoridades lo indiquen.',
  deslizamiento: 'Antes: fíjese en grietas nuevas en paredes o en el suelo y avise. Durante: salga de la casa hacia una zona plana y lejos de la ladera. Después: no vuelva a entrar hasta que revisen la vivienda.',
  incendio_forestal: 'Antes: no queme basuras y limpie la maleza alrededor de la casa. Durante: salga en dirección contraria al humo y cubra nariz y boca con un trapo húmedo. Después: no regrese hasta que el fuego esté apagado.',
};

export function respuestaZona(d, idZona) {
  const z = d.zonas.find((x) => x.id_zona === idZona);
  const p = d.planZonas.find((x) => x.id_zona === idZona);
  if (!z) return 'No encuentro esa zona.';
  let t = `En ${z.barrios} hay ${z.inmuebles} viviendas en zona de ${AMENAZA[z.tipo_amenaza]}. ` +
    `${z.inmuebles_critico} están en riesgo crítico y ${z.inmuebles_alto} en riesgo alto.`;
  if (p) t += ` Esta zona es la número ${p.orden} en la lista para atender. Lo que se hará: ${p.obra_zona}` +
    (p.inm_reubicar ? `, y ${p.inm_reubicar} familias se trasladarán a un lugar seguro` : '') +
    `. Con el plan, las viviendas en riesgo crítico pasan de ${p.criticos_antes} a ${p.criticos_despues}.`;
  return t;
}

export function respuestaTema(d, tema) {
  const m = d.plan.meta;
  const a = d.alertas.resumen;
  switch (tema) {
    case 'lluvia':
      return `Si llueve fuerte y vive cerca de un arroyo o caño: ${QUE_HACER.inundacion} Ante una emergencia llame al 123.`;
    case 'plan':
      return `El plan atiende primero las zonas con más casas en riesgo crítico. Las ${m.criticos_antes} viviendas en riesgo crítico bajan de nivel y ${fmt(m.personas_que_salen_de_critico)} personas salen del peligro, entre ellas ${m.menores_5_que_salen_de_critico} niños menores de 5 años y ${m.adultos_mayores_que_salen_de_critico} adultos mayores. Cuesta ${millones(m.costo_total)}.`;
    case 'alertas':
      return `El sistema mira la lluvia de cada zona y avisa en tres niveles: amarillo para estar atentos, naranja para prepararse y rojo para salir. En septiembre se anticipó a ${a.emergencias_detectadas} de las ${a.emergencias_del_periodo} emergencias reales. Solo avisamos a las familias que aceptaron recibir mensajes.`;
    case 'primero': {
      const top = [...d.planZonas].sort((x, y) => x.orden - y.orden).slice(0, 3);
      return 'Las zonas que se atienden primero son: ' +
        top.map((p, i) => `${i + 1}, ${p.barrios}, con ${p.criticos_antes} casas en riesgo crítico`).join('; ') +
        '. Se escogen así porque ahí está la mayor cantidad de familias en peligro.';
    }
    case 'emergencia':
      return 'En una emergencia llame al 123, la línea nacional de emergencias. Si tiene que salir, lleve documentos, medicinas, agua y una linterna, y vaya al punto de encuentro de su barrio.';
    default:
      return null;
  }
}

// Si la IA no está disponible, se busca la respuesta por palabras clave.
export function respuestaLocal(d, pregunta) {
  const q = pregunta.toLowerCase();
  const zona = d.zonas.find((z) => z.barrios.toLowerCase().split(/,\s*/).some((b) => q.includes(b.toLowerCase())));
  if (zona) return respuestaZona(d, zona.id_zona);
  if (/lluev|lluvia|inund|agua|arroyo/.test(q)) return respuestaTema(d, 'lluvia');
  if (/alerta|aviso/.test(q)) return respuestaTema(d, 'alertas');
  if (/primero|priori|orden/.test(q)) return respuestaTema(d, 'primero');
  if (/plan|obra|cuesta|costo/.test(q)) return respuestaTema(d, 'plan');
  if (/emergen|llamar|tel|ayuda/.test(q)) return respuestaTema(d, 'emergencia');
  if (/desliz|loma|ladera|grieta/.test(q)) return `Si vive en ladera: ${QUE_HACER.deslizamiento}`;
  if (/fuego|incend|encend|humo|quema|candela/.test(q)) return `Ante un incendio: ${QUE_HACER.incendio_forestal}`;
  return 'Puedo contarle el riesgo de su barrio, qué hacer si llueve fuerte, el plan de prevención o las alertas. Dígame el nombre de su barrio.';
}

// Contexto compacto para la IA: solo cifras agregadas, nunca datos de un hogar.
export function contexto(d) {
  const m = d.plan.meta;
  const zonas = [...d.planZonas].sort((x, y) => x.orden - y.orden).map((p) => {
    const z = d.zonas.find((x) => x.id_zona === p.id_zona) || {};
    return `- Prioridad ${p.orden}: ${p.barrios} (${AMENAZA[p.tipo_amenaza]}). ${z.inmuebles} viviendas, ${p.criticos_antes} en riesgo crítico → ${p.criticos_despues} con el plan. Medida: ${p.obra_zona}; familias a trasladar: ${p.inm_reubicar}.`;
  }).join('\n');
  const a = d.alertas.resumen;
  return `DATOS DE ANTICIPA (Barranquilla):\n${zonas}\n` +
    `Plan completo: ${m.criticos_antes} viviendas críticas bajan de nivel; ${m.personas_que_salen_de_critico} personas salen del riesgo crítico (${m.menores_5_que_salen_de_critico} menores de 5 años, ${m.adultos_mayores_que_salen_de_critico} adultos mayores, ${m.discapacidad_que_salen_de_critico} con discapacidad). Costo: ${millones(m.costo_total)}.\n` +
    `Alertas por lluvia: niveles amarilla, naranja y roja; anticipó ${a.emergencias_detectadas} de ${a.emergencias_del_periodo} emergencias reales de septiembre.\n` +
    `Qué hacer — Inundación: ${QUE_HACER.inundacion} Deslizamiento: ${QUE_HACER.deslizamiento} Incendio: ${QUE_HACER.incendio_forestal}\nLínea de emergencias: 123.`;
}

export async function preguntarIA(d, historial) {
  const sistema = 'Eres el asistente de Anticipa, una herramienta de prevención de riesgos de Barranquilla. ' +
    'Hablas con ciudadanos que quizá no saben leer: responde en español sencillo, en máximo 3 frases cortas, sin listas ni símbolos. ' +
    'Usa SOLO las cifras de los datos; nunca inventes números. Si no sabes algo, dilo y recomienda llamar al 123.\n\n' + contexto(d);
  const ctrl = new AbortController();
  const corte = setTimeout(() => ctrl.abort(), 25000);
  try {
    const r = await fetch(`${PUENTE}/v1/chat/completions`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'qwen', max_tokens: 220, temperature: 0.3,
        reasoning_effort: 'none',
        messages: [{ role: 'system', content: sistema }, ...historial.slice(-6)],
      }),
    });
    if (!r.ok) throw new Error(`QVAC ${r.status}`);
    const j = await r.json();
    const texto = j.choices?.[0]?.message?.content?.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    if (!texto) throw new Error('respuesta vacía');
    return texto;
  } finally { clearTimeout(corte); }
}

export async function estadoIA() {
  try {
    const r = await fetch(`${PUENTE}/estado`, { signal: AbortSignal.timeout(3000) });
    const j = await r.json();
    return j.activo ? j : null;
  } catch { return null; }
}

export async function transcribir(wav) {
  const r = await fetch(`${PUENTE}/transcribir`, {
    method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav, signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`transcripción ${r.status}`);
  return (await r.json()).texto;
}
