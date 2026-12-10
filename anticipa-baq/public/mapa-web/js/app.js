// Anticipa · Gemelo digital del riesgo de Barranquilla (MapLibre, gratis y sin token)
const COLOR = { 'Crítico': '#f43f5e', 'Alto': '#fb923c', 'Medio': '#fbbf24', 'Bajo': '#34d399' };
const NIVELES = ['Crítico', 'Alto', 'Medio', 'Bajo'];
const COLOR_AMENAZA = { inundacion: '#3b82f6', deslizamiento: '#a16207', incendio_forestal: '#ea580c' };
const NOMBRE_AMENAZA = { inundacion: 'Inundación', deslizamiento: 'Deslizamiento', incendio_forestal: 'Incendio' };
const COLOR_ALERTA = { 1: '#facc15', 2: '#f97316', 3: '#dc2626' };
const NOMBRE_ALERTA = { 1: 'Amarilla', 2: 'Naranja', 3: 'Roja' };
const MEDIDA = { reubicar: 'Reubicar', mitigar: 'Mitigar', mejorar: 'Mejorar', vigilar: 'Vigilar', comunicar: 'Comunicar' };
const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString('es-CO');
const coma = (n) => Number(n).toFixed(1).replace('.', ',');
const millones = (cop) => `$${fmt(Math.round(cop / 1e6))} M`;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const estado = { rol: 'funcionario', amenaza: 'todas', planEjecutado: false, seleccion: null, lluvia: false, hora: 0, capa: 'auto' };
let map, casas = [], zonasGeo, planZonas = [], plan, alertas, zonasPublico = [], chips = {};

// ======================= 1. MAPA =======================
function crearMapa() {
  return new Promise((ok) => {
    map = new maplibregl.Map({
      container: 'mapa', style: CONFIG.ESTILO_MAPA, center: CONFIG.CENTRO, zoom: CONFIG.ZOOM,
      pitch: CONFIG.INCLINACION, bearing: CONFIG.GIRO, antialias: true, maxPitch: 80,
      maxBounds: [[-75.05, 10.80], [-74.60, 11.20]], attributionControl: { compact: true },
    });
    // Navegación tipo Google Maps: arrastrar, rueda, clic derecho para girar/inclinar, gestos táctiles
    map.dragRotate.enable(); map.touchZoomRotate.enableRotation(); map.keyboard.enable();
    let listo = false;
    map.on('load', () => { listo = true; ok(); });
    setTimeout(() => {
      if (listo) return;
      console.warn('No cargó el mapa base; se usa fondo de respaldo');
      map.setStyle({ version: 8, sources: {}, layers: [{ id: 'fondo', type: 'background', paint: { 'background-color': '#eef0f3' } }] });
      map.once('style.load', () => { listo = true; ok(); });
    }, 15000);
  });
}
function ambiente() {
  try { map.setSky({ 'sky-color': '#f4f5f7', 'horizon-color': '#ffffff', 'fog-color': '#f4f5f7', 'sky-horizon-blend': 0.9, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.55, 'atmosphere-blend': 0 }); } catch (e) { /* versión sin cielo */ }
  map.setLight({ anchor: 'viewport', color: '#ffffff', intensity: 0.32, position: [1.4, 200, 40] });
  // Mapa más limpio: menos etiquetas de puntos de interés
  map.getStyle().layers.filter((l) => l.type === 'symbol' && /poi|housenum/.test(l.id)).forEach((l) => map.setLayoutProperty(l.id, 'visibility', 'none'));
}
function satelite() {
  map.addSource('satelite', { type: 'raster', tileSize: 256, maxzoom: 19,
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Imágenes © Esri, Maxar' });
  const primera = map.getStyle().layers.find((l) => l.type === 'symbol' || l.type === 'fill-extrusion');
  map.addLayer({ id: 'satelite', type: 'raster', source: 'satelite', paint: { 'raster-opacity': opacidadSatelite() } }, primera && primera.id);
}
function opacidadSatelite() {
  if (estado.capa === 'mapa') return 0;
  if (estado.capa === 'satelite') return 1;
  return ['interpolate', ['linear'], ['zoom'], 15.2, 0, 16.8, 1];   // auto: aparece al acercarse
}
function edificios3D() {
  const fuente = Object.keys(map.getStyle().sources).find((s) => s === 'openmaptiles');
  if (!fuente) return;
  map.getStyle().layers.filter((l) => l['source-layer'] === 'building').forEach((l) => map.setLayoutProperty(l.id, 'visibility', 'none'));
  map.addLayer({ id: 'edificios-3d', type: 'fill-extrusion', source: fuente, 'source-layer': 'building', minzoom: 12.5, paint: {
    'fill-extrusion-color': '#ffffff',
    'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 7],
    'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
    'fill-extrusion-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.85, 17.5, 0.45],
    'fill-extrusion-vertical-gradient': true,
  } });
}

// Límite de Barranquilla: la ciudad queda marcada y el resto atenuado
async function cargarLimite() {
  const intentos = [
    () => fetch(CONFIG.LIMITE_LOCAL).then((r) => { if (!r.ok) throw 0; return r.json(); }),
    () => fetch('https://nominatim.openstreetmap.org/search?q=Barranquilla,Atl%C3%A1ntico,Colombia&polygon_geojson=1&format=geojson&limit=1')
      .then((r) => r.json()).then((g) => { if (!g.features?.length || g.features[0].geometry.type === 'Point') throw 0; return g; }),
  ];
  for (const f of intentos) { try { const g = await f(); if (g.features?.length) return g; } catch (e) { /* siguiente */ } }
  return null;
}
function dibujarLimite(geo) {
  if (!geo) return;
  const anillos = [];
  geo.features.forEach(({ geometry: g }) => {
    if (g.type === 'Polygon') anillos.push(g.coordinates[0]);
    if (g.type === 'MultiPolygon') g.coordinates.forEach((p) => anillos.push(p[0]));
  });
  map.addSource('mascara', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], ...anillos] } } });
  map.addLayer({ id: 'mascara', type: 'fill', source: 'mascara', paint: { 'fill-color': '#f4f5f7', 'fill-opacity': 0.75 } });
  map.addSource('limite', { type: 'geojson', data: geo });
  map.addLayer({ id: 'limite', type: 'line', source: 'limite', paint: { 'line-color': '#1e3a8a', 'line-width': 2, 'line-opacity': 0.6, 'line-dasharray': [3, 2] } });
}

// ======================= 2. DATOS =======================
async function cargarDatos() {
  const leer = (f) => fetch('data/' + f).then((r) => r.json());
  const [inm, zon, pz, pl, al, pub] = await Promise.all(['inmuebles.geojson', 'zonas_amenaza.geojson', 'plan_zonas.json', 'plan.json', 'alertas.json', 'zonas_publico.json'].map(leer));
  zonasGeo = zon; planZonas = pz; plan = pl; alertas = al; zonasPublico = pub;
  casas = inm.features.map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
}
function cuadrado(lon, lat, m = 7) {
  const dLat = m / 110540, dLon = m / (111320 * Math.cos(lat * Math.PI / 180));
  return [[[lon - dLon, lat - dLat], [lon + dLon, lat - dLat], [lon + dLon, lat + dLat], [lon - dLon, lat + dLat], [lon - dLon, lat - dLat]]];
}
function centroZona(id) {
  const c = casas.filter((x) => x.id_zona === id);
  return [c.reduce((s, x) => s + x.lon, 0) / c.length, c.reduce((s, x) => s + x.lat, 0) / c.length];
}

// Prioridad de la zona según su riesgo promedio (alta = rojo, media = naranja, baja = amarillo claro)
const CLASE_ZONA = { alta: '#dc2626', media: '#f97316', baja: '#facc15' };
function claseZona(id) {
  const z = zonasPublico.find((x) => x.id_zona === id) || {};
  const r = z.riesgo_promedio ?? 0;
  return r >= 31 || (z.inmuebles_critico ?? 0) >= 10 ? 'alta' : r >= 26 ? 'media' : 'baja';
}
function dibujarCapas() {
  zonasGeo.features.forEach((f) => { f.properties.clase_zona = claseZona(f.properties.id_zona); });
  map.addSource('zonas', { type: 'geojson', data: zonasGeo, promoteId: 'id_zona' });
  const alerta = ['coalesce', ['feature-state', 'alerta'], 0];
  const color = ['match', alerta, 1, COLOR_ALERTA[1], 2, COLOR_ALERTA[2], 3, COLOR_ALERTA[3],
    ['match', ['get', 'clase_zona'], 'alta', CLASE_ZONA.alta, 'media', CLASE_ZONA.media, CLASE_ZONA.baja]];
  const poligono = ['==', ['geometry-type'], 'Polygon'];
  map.addLayer({ id: 'zonas-relleno', type: 'fill', source: 'zonas', filter: poligono,
    paint: { 'fill-color': color, 'fill-opacity': ['case', ['>', alerta, 0], 0.42,
      ['==', ['get', 'clase_zona'], 'alta'], ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.34, 0.2],
      ['==', ['get', 'clase_zona'], 'media'], ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.26, 0.14],
      ['case', ['==', ['get', 'nivel_amenaza'], 'alta'], 0.2, 0.1]] } });
  map.addLayer({ id: 'zonas-borde', type: 'line', source: 'zonas', filter: poligono,
    paint: { 'line-color': color, 'line-width': ['case', ['>', alerta, 0], 3, ['==', ['get', 'clase_zona'], 'alta'], 2, 1.2], 'line-opacity': 0.8 } });
  map.addLayer({ id: 'cauces', type: 'line', source: 'zonas', filter: ['==', ['geometry-type'], 'LineString'],
    paint: { 'line-color': '#60a5fa', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 17, 10], 'line-opacity': 0.8 },
    layout: { 'line-cap': 'round', 'line-join': 'round' } });

  // Simulación de amenaza (agua, tierra, fuego) dentro de la zona
  map.addSource('peligro', { type: 'geojson', promoteId: 'id_zona', data: { type: 'FeatureCollection', features: zonasGeo.features.filter((f) => f.geometry.type === 'Polygon') } });
  // Oculta hasta simular: una extrusión de altura 0 igual se pinta y tapaba el color de las zonas
  map.addLayer({ id: 'peligro', type: 'fill-extrusion', source: 'peligro', filter: ['==', ['get', 'id_zona'], ''], paint: {
    'fill-extrusion-color': ['match', ['get', 'tipo_amenaza'], 'inundacion', '#3b82f6', 'deslizamiento', '#92633a', '#f97316'],
    'fill-extrusion-height': ['coalesce', ['feature-state', 'h'], 0], 'fill-extrusion-opacity': 0.55 } });

  // Inmuebles del reto: pequeños edificios coloreados por riesgo
  map.addSource('casas', { type: 'geojson', promoteId: 'id_inmueble', data: { type: 'FeatureCollection',
    features: casas.map((c) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: cuadrado(c.lon, c.lat, 8) },
      properties: { id_inmueble: c.id_inmueble, tipo_amenaza: c.tipo_amenaza, nivel: c.nivel, puntaje: c.puntaje } })) } });
  const nivel = ['coalesce', ['feature-state', 'nivel'], ['get', 'nivel']];
  map.addLayer({ id: 'casas', type: 'fill-extrusion', source: 'casas', paint: {
    'fill-extrusion-color': ['case', ['boolean', ['feature-state', 'sel'], false], '#2563eb',
      ['==', ['feature-state', 'afectada'], 'deslizamiento'], '#5b3a1a', ['==', ['feature-state', 'afectada'], 'incendio_forestal'], '#374151',
      ['==', ['feature-state', 'afectada'], 'inundacion'], '#1d4ed8',
      ['match', nivel, 'Crítico', COLOR['Crítico'], 'Alto', COLOR.Alto, 'Medio', COLOR.Medio, COLOR.Bajo]],
    'fill-extrusion-height': ['+', 12, ['*', 0.45, ['coalesce', ['feature-state', 'puntaje'], ['get', 'puntaje']]]],
    'fill-extrusion-opacity': 0.96, 'fill-extrusion-vertical-gradient': true } });

  const caja = (p, r = 10) => [[p.x - r, p.y - r], [p.x + r, p.y + r]];
  
let seleccionProyecto = false;

window.addEventListener('message', (evento) => {

  if (evento.origin !== window.location.origin) return;
  if (evento.source !== window.parent) return;

  if (evento.data?.tipo === 'SELECCIONAR_TERRENO') {

    seleccionProyecto = true;

    map.getCanvas().style.cursor = 'crosshair';

  }

});

  map.on('click', (e) => {
    
if (seleccionProyecto) {

  seleccionProyecto = false;

  map.getCanvas().style.cursor = '';

  window.parent.postMessage({
    tipo: 'TERRENO_SELECCIONADO',
    coordenadas: {
      longitud: e.lngLat.lng,
      latitud: e.lngLat.lat
    }
  }, window.location.origin);

  return;

}

    const casa = estado.rol === 'funcionario' && map.queryRenderedFeatures(caja(e.point), { layers: ['casas'] })[0];
    if (casa) return verCasa(casas.find((c) => c.id_inmueble === casa.properties.id_inmueble));
    const zona = map.queryRenderedFeatures(e.point, { layers: ['zonas-relleno'] })[0];
    if (zona) verZona(zona.properties.id_zona);
  });
  const globo = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'globo' });
  map.on('mousemove', (e) => {
    const f = estado.rol === 'funcionario' && map.queryRenderedFeatures(caja(e.point, 6), { layers: ['casas'] })[0];
    if (!f) { globo.remove(); return; }
    const c = casas.find((x) => x.id_inmueble === f.properties.id_inmueble), n = nivelActual(c);
    globo.setLngLat([c.lon, c.lat]).setHTML(`<b>${c.id_inmueble}</b> · <span style="color:${COLOR[n]}">${n} ${coma(puntajeActual(c))}</span><br><small>${c.barrio} · clic para ver la ficha</small>`).addTo(map);
  });
  ['casas', 'zonas-relleno'].forEach((l) => {
    map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
  });
  map.on('rotate', () => { $('brujula').style.transform = `rotate(${-map.getBearing()}deg)`; });
  crearChips();
}

// Chips flotantes por zona (como la etiqueta de la referencia)
function crearChips() {
  planZonas.forEach((z) => {
    const el = document.createElement('div');
    el.className = 'chip-zona';
    el.onclick = (e) => { e.stopPropagation(); verZona(z.id_zona); };
    chips[z.id_zona] = { el, marcador: new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(centroZona(z.id_zona)).addTo(map), z };
  });
  actualizarChips();
}
function actualizarChips() {
  Object.values(chips).forEach(({ el, z }) => {
    const visible = estado.amenaza === 'todas' || z.tipo_amenaza === estado.amenaza;
    el.style.display = visible ? 'flex' : 'none';

const financiada = zonasFinanciadas.has(z.id_zona);

el.style.opacity =
  modoPresupuestal && !financiada ? '0.30' : '1';

el.style.outline =
  modoPresupuestal && financiada
    ? '3px solid #00e5a0'
    : '';

el.style.boxShadow =
  modoPresupuestal && financiada
    ? '0 0 18px #00e5a0'
    : '';

    const crit = casas.filter((c) => c.id_zona === z.id_zona && nivelActual(c) === 'Crítico').length;
    const nivelAl = estado.lluvia || estado.hora ? (alertas.nivel_por_zona[z.id_zona] || [])[estado.hora] || 0 : 0;
    [1, 2, 3].forEach((n) => el.classList.toggle('alerta-' + n, nivelAl === n));   // sin borrar las clases del marcador
    const cl = claseZona(z.id_zona);
    el.innerHTML = `<span class="orden">${z.orden}</span><i style="background:${CLASE_ZONA[cl]}"></i>${cl === 'alta' ? '⚠ ' : ''}${z.id_zona} <b style="color:${nivelAl ? COLOR_ALERTA[nivelAl] : CLASE_ZONA[cl] === CLASE_ZONA.baja ? '#a16207' : CLASE_ZONA[cl]}">${nivelAl ? NOMBRE_ALERTA[nivelAl] : crit + ' crít.'}</b>`;
  });
}


let zonasFinanciadas = new Set();
let modoPresupuestal = false;

const nivelActual = (c) => (estado.planEjecutado ? c.nivel_despues : c.nivel);
const puntajeActual = (c) => (estado.planEjecutado ? c.puntaje_despues : c.puntaje);
const pintarCasa = (c) => map.setFeatureState({ source: 'casas', id: c.id_inmueble }, { nivel: nivelActual(c), puntaje: puntajeActual(c) });

// ======================= 3. CÁMARA (tipo Google Maps) =======================
function controlesCamara() {
  const mover = (o) => map.easeTo({ ...o, duration: 500 });
  $('camMas').onclick = () => mover({ zoom: map.getZoom() + 1 });
  $('camMenos').onclick = () => mover({ zoom: map.getZoom() - 1 });
  $('camIzq').onclick = () => mover({ bearing: map.getBearing() - 30 });
  $('camDer').onclick = () => mover({ bearing: map.getBearing() + 30 });
  $('camNorte').onclick = () => mover({ bearing: 0 });
  $('cam3D').onclick = () => { const plano = map.getPitch() > 5; mover({ pitch: plano ? 0 : 60 }); $('cam3D').textContent = plano ? '2D' : '3D'; };
  $('camInicio').onclick = inicio;
  $('btnCapa').onclick = () => {
    estado.capa = { auto: 'satelite', satelite: 'mapa', mapa: 'auto' }[estado.capa];
    if (map.getLayer('satelite')) map.setPaintProperty('satelite', 'raster-opacity', opacidadSatelite());
    $('btnCapa').classList.toggle('activo', estado.capa === 'satelite');
    toast({ auto: 'Satélite automático al acercarse', satelite: 'Vista satelital', mapa: 'Vista de mapa' }[estado.capa], 1800);
  };
  $('btnPanel').onclick = () => { $('hoja').classList.toggle('cerrada'); ajustarPadding(); };
}
function ajustarPadding() {
  const abierta = !$('hoja').classList.contains('cerrada');
  map.easeTo({ padding: { top: 90, bottom: abierta ? window.innerHeight * 0.36 : 0, left: 0, right: 0 }, duration: 400 });
}
function inicio() {
  cerrarLateral(); vistaPrevia = null;
  map.flyTo({ center: CONFIG.CENTRO, zoom: CONFIG.ZOOM, pitch: CONFIG.INCLINACION, bearing: CONFIG.GIRO, duration: 1800 });
}

// ======================= 4. FILTROS Y ROLES =======================
function menus() {
  document.querySelectorAll('[data-menu]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); document.querySelectorAll('.lista-menu').forEach((m) => m.id !== b.dataset.menu && m.classList.add('oculto')); $(b.dataset.menu).classList.toggle('oculto'); }; });
  document.addEventListener('click', () => document.querySelectorAll('.lista-menu').forEach((m) => m.classList.add('oculto')));
  document.querySelectorAll('[data-amenaza]').forEach((b) => { b.onclick = () => { estado.amenaza = b.dataset.amenaza; $('txtAmenaza').textContent = b.textContent; aplicarFiltros(); }; });
  document.querySelectorAll('[data-rol]').forEach((b) => { b.onclick = () => cambiarRol(b.dataset.rol); });
  $('avatar').onclick = () => cambiarRol(estado.rol === 'funcionario' ? 'publico' : 'funcionario');
}
function cambiarRol(rol) {
  estado.rol = rol;

if (window.parent !== window) {
  window.parent.postMessage({
    tipo: 'ROL_ACTUALIZADO',
    rol: rol
  }, window.location.origin);
}
  $('txtRol').textContent = rol === 'funcionario' ? 'Funcionario' : 'Consulta pública';
  $('avatar').textContent = rol === 'funcionario' ? 'F' : 'P';
  cerrarLateral(); aplicarFiltros();
  toast(rol === 'publico' ? 'Vista pública: solo datos agregados por zona (Ley 1581)' : 'Vista de funcionario', 2200);
}
const visible = (c) => estado.rol === 'funcionario' && (estado.amenaza === 'todas' || c.tipo_amenaza === estado.amenaza);
function aplicarFiltros() {
  const f = estado.amenaza === 'todas' ? null : ['==', ['get', 'tipo_amenaza'], estado.amenaza];
  map.setFilter('casas', f);
  map.setLayoutProperty('casas', 'visibility', estado.rol === 'funcionario' ? 'visible' : 'none');
  const pol = ['==', ['geometry-type'], 'Polygon'];
  map.setFilter('zonas-relleno', f ? ['all', pol, f] : pol);
  map.setFilter('zonas-borde', f ? ['all', pol, f] : pol);
  document.querySelectorAll('.solo-func').forEach((el) => el.classList.toggle('oculto', estado.rol !== 'funcionario'));
  actualizarIndicadores(); renderLista(); actualizarChips(); renderZonasBarras();
}


window.addEventListener('message', (evento) => {

  if (evento.origin !== window.location.origin) return;
  if (evento.source !== window.parent) return;

  if (evento.data?.tipo !== 'CAMBIAR_AMENAZA') return;

  const amenazas = {
    'Inundación': 'inundacion',
    'Deslizamiento': 'deslizamiento',
    'Incendio': 'incendio_forestal',
    'Todas': 'todas'
  };

  const amenaza = amenazas[evento.data.amenaza];

  if (!amenaza) return;

  if (!map || !map.getLayer('casas')) return;

  estado.amenaza = amenaza;

  document.getElementById('txtAmenaza').textContent =
    amenaza === 'todas'
      ? 'Todas las amenazas'
      : evento.data.amenaza;

  cerrarLateral();
  aplicarFiltros();

  console.log('Filtro aplicado:', amenaza);

});


// ======================= 5. TARJETAS =======================
function actualizarIndicadores() {
  const sel = casas.filter((c) => estado.amenaza === 'todas' || c.tipo_amenaza === estado.amenaza);
  const crit = sel.filter((c) => nivelActual(c) === 'Crítico');
  const suma = (a, k) => a.reduce((s, c) => s + c[k], 0);
  $('kCrit').textContent = fmt(crit.length);
  $('kCritSub').textContent = `inmuebles críticos · ${fmt(suma(crit, 'num_personas'))} personas de ${fmt(suma(sel, 'num_personas'))}`;
  const base = plan.indicadores.en_riesgo_critico;
  [['kMen', 'aMen', 'menores_5', base.menores_5], ['kMay', 'aMay', 'adultos_mayores', base.adultos_mayores], ['kDis', 'aDis', 'personas_discapacidad', base.personas_discapacidad]]
    .forEach(([k, a, campo, total]) => { const v = suma(crit, campo); $(k).textContent = fmt(v); $(a).style.setProperty('--p', `${total ? (v / total) * 100 : 0}%`); });
  const por = NIVELES.map((n) => sel.filter((c) => nivelActual(c) === n).length), max = Math.max(1, ...por);
  $('barrasNivel').innerHTML = NIVELES.map((n, i) => `<div style="height:${8 + (por[i] / max) * 46}px;background:${COLOR[n]}"><span>${por[i]}</span><small>${n.slice(0, 4)}</small></div>`).join('');

if (window.parent !== window) {

  const criticosGlobales = casas.filter(
    c => nivelActual(c) === 'Crítico'
  );

  window.parent.postMessage({

    tipo: 'INDICADORES_ACTUALIZADOS',

    indicadores: {

      niveles: Object.fromEntries(
        NIVELES.map(n => [
          n,
          casas.filter(c => nivelActual(c) === n).length
        ])
      ),

      criticos: criticosGlobales.length,

      personasCriticas: suma(
        criticosGlobales, 'num_personas'
      ),

      menores_5: suma(
        criticosGlobales, 'menores_5'
      ),

      adultos_mayores: suma(
        criticosGlobales, 'adultos_mayores'
      ),

      personas_discapacidad: suma(
        criticosGlobales, 'personas_discapacidad'
      )

    }

  }, window.location.origin);

}

}
function renderPlan() {
  const m = plan.meta, mf = plan.meta_fisica;
  $('metaCrit').textContent = `${m.criticos_que_bajan_de_nivel} de ${m.criticos_antes}`;
  $('metaSub').textContent = `inmuebles críticos bajan de nivel · ${fmt(m.personas_que_salen_de_critico)} personas salen de riesgo crítico (${m.menores_5_que_salen_de_critico} menores de 5)`;
  $('metaCosto').textContent = `Costo ${millones(m.costo_total)} · solo obras: ${mf.criticos_que_bajan_de_nivel}/${mf.criticos_antes}`;
  $('listaPlan').innerHTML = planZonas.map((z) => `
    <div class="fz" data-z="${z.id_zona}"><div class="n">${z.orden}</div>
      <div class="d"><b>${z.id_zona}</b> · ${NOMBRE_AMENAZA[z.tipo_amenaza]}<small>${z.inm_reubicar ? `Reubicar ${z.inm_reubicar} · ` : ''}${z.obra_zona || 'sin obra'} · mejorar ${z.inm_mejorar}</small></div>
      <div class="c">${z.criticos_antes} → ${z.criticos_despues}</div></div>`).join('');
  document.querySelectorAll('.fz').forEach((el) => { el.onclick = () => verZona(el.dataset.z); });
  const v = plan.validacion;
  $('valRazon').textContent = `${coma(v.razon_critico_vs_bajo)}×`;
  const ev = v.eventos_200m_por_nivel, mx = Math.max(...Object.values(ev));
  $('barrasValid').innerHTML = NIVELES.map((n) => `<div style="height:${8 + (ev[n] / mx) * 46}px;background:${COLOR[n]}"><span>${coma(ev[n])}</span><small>${n.slice(0, 4)}</small></div>`).join('');
  $('valSens').textContent = `Sensibilidad: moviendo todos los pesos ±20 % en 200 simulaciones, el orden de prioridad casi no cambia (Spearman ${v.sensibilidad.spearman_p5_mediana[1]}).`;
  renderZonasBarras();
}
function renderZonasBarras(hechas = null) {
  const max = Math.max(...planZonas.map((z) => z.criticos_antes), 1);
  $('zonasBarras').innerHTML = planZonas.map((z) => {
    const ok = hechas ? hechas.has(z.id_zona) : estado.planEjecutado;
    return `<div class="z" data-z="${z.id_zona}" title="${z.id_zona}: ${z.criticos_antes} críticos"><div class="b ${ok ? 'hecho' : ''}" style="height:${6 + (z.criticos_antes / max) * 40}px"></div><div class="ok ${ok ? 'hecho' : ''}">✓</div><small>${z.orden}</small></div>`;
  }).join('');
  document.querySelectorAll('.zonas-barras .z').forEach((el) => { el.onclick = () => verZona(el.dataset.z); });
}

// ======================= 6. PANEL LATERAL =======================
function abrirLateral(html) { $('lateral').innerHTML = `<button class="x" onclick="cerrarYVolver()" title="Cerrar y volver a la vista general">✕</button>${html}`; $('lateral').classList.remove('oculto'); }
// Guarda la vista general antes de acercarse, para volver a ella al cerrar con la X
let vistaPrevia = null;
function guardarVista() {
  if (vistaPrevia) return;   // si se salta de casa en casa, se conserva la vista general original
  vistaPrevia = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  if (vistaPrevia.zoom > 15) vistaPrevia = { center: CONFIG.CENTRO, zoom: CONFIG.ZOOM, pitch: CONFIG.INCLINACION, bearing: CONFIG.GIRO };
}
function cerrarYVolver() {
  cerrarLateral();
  const v = vistaPrevia || { center: CONFIG.CENTRO, zoom: CONFIG.ZOOM, pitch: CONFIG.INCLINACION, bearing: CONFIG.GIRO };
  vistaPrevia = null;
  map.flyTo({ ...v, speed: 0.8, curve: 1.5, essential: true });
}
window.cerrarYVolver = cerrarYVolver;
let marcadorSel = null, orbita = null;
const detenerOrbita = () => { if (orbita) cancelAnimationFrame(orbita); orbita = null; };
['mousedown', 'wheel', 'touchstart'].forEach((ev) => $('mapa').addEventListener(ev, detenerOrbita));
function cerrarLateral() {
  $('lateral').classList.add('oculto'); detenerOrbita(); if (window.speechSynthesis) callar();
  if (marcadorSel) { marcadorSel.remove(); marcadorSel = null; }
  if (estado.seleccion) map.setFeatureState({ source: 'casas', id: estado.seleccion.id_inmueble }, { sel: false });
  estado.seleccion = null;
  document.querySelectorAll('.fz').forEach((el) => el.classList.remove('activa'));
}
window.cerrarLateral = cerrarLateral;
const barra = (l, v, max, color, txt) => `<div class="barra-dato">${l}<span>${txt ?? fmt(v)}</span><div><i style="width:${max ? Math.min(100, (v / max) * 100) : 0}%;background:${color}"></i></div></div>`;

function verCasa(c, volar = true) {
  if (!c) return;
  if (volar) guardarVista();
  cerrarLateral(); if (!estado.lluvia) limpiarAlertas();
  estado.seleccion = c;
  map.setFeatureState({ source: 'casas', id: c.id_inmueble }, { sel: true });
  const el = document.createElement('div'); el.className = 'punto-sel';
  marcadorSel = new maplibregl.Marker({ element: el }).setLngLat([c.lon, c.lat]).addTo(map);
  const aportes = (c.variables_clave || '').split(';').map((s) => s.trim()).filter(Boolean)
    .map((s) => { const m = s.match(/(.+)\(\+?(-?\d+)\)/); return m ? [m[1].trim(), +m[2]] : [s, 0]; });
  const maxAp = Math.max(1, ...aportes.map((a) => a[1]));
  const medidas = (c.medidas || '').split(/[;,|]/).map((s) => s.trim()).filter(Boolean).map((s) => MEDIDA[s] || s);

if (
  estado.rol === 'funcionario' &&
  window.parent !== window
) {
  window.parent.postMessage({
    tipo: 'INMUEBLE_SELECCIONADO',
    inmueble: {
      id: c.id_inmueble,
      zona: c.id_zona,
      amenaza: NOMBRE_AMENAZA[c.tipo_amenaza],
      puntaje: puntajeActual(c),
      nivel: nivelActual(c),
      posicion: c.posicion,
      aportes: aportes,
      medidas: medidas
    }
  }, window.location.origin);
}

  abrirLateral(`
    <button class="btn btn-voz" onclick="hablarCasa(this)">🔊 Escuchar</button>
    <div class="etiqueta">${c.id_inmueble} · ${c.id_zona} · prioridad ${c.posicion} de ${casas.length}</div>
    <h2>${c.barrio} · ${NOMBRE_AMENAZA[c.tipo_amenaza]}</h2>
    <div class="cab"><div><div class="pt" style="color:${COLOR[c.nivel]}">${coma(c.puntaje)}</div><span class="niv" style="background:${COLOR[c.nivel]}22;color:${COLOR[c.nivel]}">${c.nivel}</span></div>
      <div class="sub" style="text-align:right">${c.num_personas} personas<br>${c.menores_5} menores de 5 · ${c.adultos_mayores} mayores</div></div>
    ${barra('Amenaza', c.A, 1, '#3b82f6', c.A.toFixed(2))}${barra('Vulnerabilidad física', c.VF, 1, '#fb923c', c.VF.toFixed(2))}${barra('Vulnerabilidad social', c.VS, 1, '#8b5cf6', c.VS.toFixed(2))}
    <div class="bloque azul">${c.explicacion}</div>
    <div class="bloque"><b>Lo que más suma al puntaje</b>${aportes.map(([n, v]) => barra(n, v, maxAp, '#2563eb', `+${v}`)).join('')}</div>
    <div class="bloque verde"><b>Plan:</b> ${medidas.length ? medidas.join(' + ') : 'sin medida directa'}<br>Después del plan: <b>${coma(c.puntaje_despues)} · ${c.nivel_despues}</b></div>`);
  document.querySelectorAll('.fz').forEach((x) => x.classList.toggle('activa', x.dataset.z === c.id_zona));
  if (!volar) return;
  detenerOrbita();
  map.flyTo({ center: [c.lon, c.lat], zoom: 18.3, pitch: 68, bearing: map.getBearing() + 45, speed: 0.7, curve: 1.6, essential: true });
  map.once('moveend', () => {
    const girar = () => { map.setBearing(map.getBearing() + 0.05); orbita = requestAnimationFrame(girar); };
    if (estado.seleccion === c) orbita = requestAnimationFrame(girar);
  });
}

function encuadrar(lista, zoomMax = 16.2) {
  const lons = lista.map((c) => c.lon), lats = lista.map((c) => c.lat);
  map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 80, maxZoom: zoomMax, pitch: 58, duration: 1600 });
}
function verZona(id) {
  guardarVista();
  cerrarLateral(); if (!estado.lluvia) limpiarAlertas();
  document.querySelectorAll('.fz').forEach((el) => el.classList.toggle('activa', el.dataset.z === id));
  encuadrar(casas.filter((c) => c.id_zona === id));
  const z = planZonas.find((x) => x.id_zona === id), pub = zonasPublico.find((x) => x.id_zona === id) || {};

if (z && window.parent !== window) {
  window.parent.postMessage({
    tipo: 'ZONA_SELECCIONADA',
    zona: {
      id: id,
      orden: z.orden,
      barrios: z.barrios,
      amenaza: NOMBRE_AMENAZA[z.tipo_amenaza],
      criticos: pub.inmuebles_critico ?? z.criticos_antes,
      inmuebles: z.inmuebles_zona,
      personas: z.personas_zona,
      menores: pub.menores_5_criticos ?? 0,
      adultos: pub.adultos_mayores_criticos ?? 0,
      discapacidad: pub.discapacidad_criticos ?? 0,
      riesgoPromedio: pub.riesgo_promedio ?? null,
      medida: estado.rol === 'funcionario'
        ? z.medida_principal : null,
      costo: estado.rol === 'funcionario'
        ? z.costo_cop : null,
      justificacion: estado.rol === 'funcionario'
        ? z.justificacion : null
    }
  }, window.location.origin);
}

  const comun = `
    <button class="btn btn-voz" onclick="hablarZona('${id}', this)">🔊 Escuchar</button>
    <div class="etiqueta">Zona ${id} · orden ${z.orden} de ${planZonas.length}</div>
    <h2>${NOMBRE_AMENAZA[z.tipo_amenaza]} · ${z.barrios}</h2>
    <div class="cab"><div><div class="pt">${pub.inmuebles_critico ?? z.criticos_antes}</div><span class="sub">inmuebles críticos</span></div>
      <div class="sub" style="text-align:right">${fmt(z.inmuebles_zona)} inmuebles · ${fmt(z.personas_zona)} personas<br>Riesgo promedio ${coma(pub.riesgo_promedio ?? 0)}</div></div>`;
  const vulnerables = `<div class="bloque">${barra('Menores de 5 en crítico', pub.menores_5_criticos ?? 0, 40, '#8b5cf6')}${barra('Adultos mayores en crítico', pub.adultos_mayores_criticos ?? 0, 40, '#0ea5e9')}${barra('Con discapacidad en crítico', pub.discapacidad_criticos ?? 0, 40, '#f43f5e')}</div>`;
  const detalle = estado.rol === 'funcionario'
    ? `<div class="bloque verde"><b>${z.medida_principal}</b> · costo ${millones(z.costo_cop)}<br>${z.justificacion}</div>`
    : `<div class="bloque verde">La alcaldía tiene un plan de prevención para esta zona. Si vive aquí, inscríbase para recibir alertas y conozca su punto de encuentro.</div>`;
  abrirLateral(`${comun}${vulnerables}${detalle}
    <button class="btn primario ancho" onclick="simularZona('${id}')">▶ Simular ${NOMBRE_AMENAZA[z.tipo_amenaza].toLowerCase()}</button><div id="resultadoSim"></div>`);
}

// ======================= 7. SIMULACIÓN DE AMENAZA EN UNA ZONA =======================
const distM = (a, b) => Math.hypot((a[0] - b[0]) * 111320 * Math.cos(a[1] * Math.PI / 180), (a[1] - b[1]) * 110540);
let simulando = false;

window.addEventListener('message', (evento) => {

  if (evento.origin !== window.location.origin) return;
  if (evento.source !== window.parent) return;

  if (evento.data?.tipo === 'SIMULAR_ZONA') {

    const id = evento.data.id;

    if (planZonas.some(z => z.id_zona === id)) {
      simularZona(id);
    }

  }

});

async function simularZona(id) {
  if (simulando) return; simulando = true;
  const tipo = planZonas.find((x) => x.id_zona === id).tipo_amenaza;
  const feats = zonasGeo.features.filter((f) => f.properties.id_zona === id);
  const alta = feats.find((f) => f.geometry.type === 'Polygon' && f.properties.nivel_amenaza === 'alta') || feats[0];
  const cauce = feats.find((f) => f.geometry.type === 'LineString');
  const anillo = alta.geometry.coordinates[0];
  const centro = [anillo.reduce((s, q) => s + q[0], 0) / anillo.length, anillo.reduce((s, q) => s + q[1], 0) / anillo.length];
  const origen = (c) => (tipo === 'inundacion' && cauce ? Math.min(...cauce.geometry.coordinates.map((q) => distM([c.lon, c.lat], q))) : distM([c.lon, c.lat], centro));
  const expuestas = casas.filter((c) => c.id_zona === id && c.nivel_amenaza_final !== 'baja').map((c) => ({ c, d: origen(c) })).sort((a, b) => a.d - b.d);
  const dMax = Math.max(1, ...expuestas.map((x) => x.d));
  map.setFilter('peligro', ['==', ['get', 'id_zona'], id]);
  const res = $('resultadoSim'), altura = { inundacion: 4, deslizamiento: 3, incendio_forestal: 6 }[tipo];
  const afect = [], t0 = performance.now(), DUR = 7000;
  await new Promise((fin) => {
    const paso = (ahora) => {
      const t = Math.min(1, (ahora - t0) / DUR);
      map.setFeatureState({ source: 'peligro', id }, { h: tipo === 'incendio_forestal' ? altura * t * (0.7 + 0.3 * Math.sin(ahora / 120)) : altura * t });
      map.setBearing(map.getBearing() + 0.06);
      while (afect.length < expuestas.length && expuestas[afect.length].d <= t * dMax) {
        const c = expuestas[afect.length].c; afect.push(c);
        if (estado.rol === 'funcionario') map.setFeatureState({ source: 'casas', id: c.id_inmueble }, { afectada: tipo });
      }
      const s = (k) => afect.reduce((a, c) => a + c[k], 0);
      if (res) res.innerHTML = `<div class="bloque azul"><b style="font-size:16px">${afect.length}</b> inmuebles afectados · <b style="font-size:16px">${fmt(s('num_personas'))}</b> personas<br>${s('menores_5')} menores de 5 · ${s('adultos_mayores')} adultos mayores · ${s('personas_discapacidad')} con discapacidad</div>`;
      if (t < 1) requestAnimationFrame(paso); else fin();
    };
    requestAnimationFrame(paso);
  });
  const graves = (n) => n === 'Crítico' || n === 'Alto';
  const antes = afect.filter((c) => graves(c.nivel)).length, despues = afect.filter((c) => graves(c.nivel_despues)).length;
  const reub = afect.filter((c) => /reubicar/.test(c.medidas || '')).length;
  if ($('resultadoSim')) $('resultadoSim').innerHTML += `<div class="bloque verde">De los afectados, <b>${antes}</b> están hoy en riesgo alto o crítico. Con el plan quedarían <b>${despues}</b> (${reub} familias reubicadas antes del evento).</div>
    <button class="btn ancho" onclick="limpiarSimulacion('${id}')">Limpiar simulación</button>`;
  simulando = false;
}
function limpiarSimulacion(id) {
  map.setFeatureState({ source: 'peligro', id }, { h: 0 });
  map.setFilter('peligro', ['==', ['get', 'id_zona'], '']);
  casas.filter((c) => c.id_zona === id).forEach((c) => map.setFeatureState({ source: 'casas', id: c.id_inmueble }, { afectada: null }));
  if ($('resultadoSim')) $('resultadoSim').innerHTML = '';
}
window.simularZona = simularZona; window.limpiarSimulacion = limpiarSimulacion;

// ======================= 8. LISTA PRIORIZADA =======================
function llenarSelect(id, v) { $(id).innerHTML += [...new Set(v)].sort().map((x) => `<option>${x}</option>`).join(''); }
function renderLista() {
  const f = { l: $('fLocalidad').value, b: $('fBarrio').value, z: $('fZona').value, n: $('fNivel').value };
  const filas = casas.filter((c) => visible(c) && (!f.l || c.localidad === f.l) && (!f.b || c.barrio === f.b) && (!f.z || c.id_zona === f.z) && (!f.n || nivelActual(c) === f.n))
    .sort((a, b) => a.posicion - b.posicion);
  $('cuentaLista').textContent = `${filas.length} inmuebles`;
  $('cuerpoLista').innerHTML = filas.slice(0, 250).map((c) => {
    const n = nivelActual(c);
    const med = (c.medidas || '').split(/[;,|]/).map((s) => MEDIDA[s.trim()] || s.trim()).filter(Boolean).join(' + ') || '—';
    return `<tr data-id="${c.id_inmueble}"><td>${c.posicion}</td><td>${c.id_inmueble}</td><td>${c.barrio}</td><td>${c.id_zona}</td><td>${coma(puntajeActual(c))}</td>
      <td><span class="niv" style="background:${COLOR[n]}22;color:${COLOR[n]}">${n}</span></td><td>${med}</td><td>${c.num_personas}</td></tr>`;
  }).join('');
}
['fLocalidad', 'fBarrio', 'fZona', 'fNivel'].forEach((id) => { $(id).onchange = renderLista; });
$('cuerpoLista').onclick = (e) => { const tr = e.target.closest('tr'); if (tr) verCasa(casas.find((c) => c.id_inmueble === tr.dataset.id)); };

// ======================= 9. EJECUTAR PLAN (paso a paso, en orden) =======================
function toast(txt, ms) { $('toast').textContent = txt; $('toast').classList.remove('oculto'); clearTimeout(toast.t); if (ms) toast.t = setTimeout(() => $('toast').classList.add('oculto'), ms); }
$('btnPlan').onclick = async () => {
  
if (estado.planEjecutado) {

  estado.planEjecutado = false;

  $('btnPlan').textContent = '▶ Ejecutar plan';

  casas.forEach(pintarCasa);

  actualizarIndicadores();
  renderLista();
  renderZonasBarras();
  actualizarChips();

  window.parent.postMessage({
    tipo: 'PLAN_ACTUALIZADO',
    ejecutado: false
  }, window.location.origin);

  return;
}

  $('btnPlan').disabled = true; cerrarLateral(); inicio(); await esperar(1500);
  const hechas = new Set();
  for (const p of plan.pasos) {
    toast(`Paso ${p.paso} de ${plan.pasos.length} · ${p.accion} · quedan ${p.criticos} críticos`);
    if (!hechas.has(p.zona)) {
      hechas.add(p.zona);
      estado.planEjecutado = true;
      casas.filter((c) => c.id_zona === p.zona).forEach(pintarCasa);
      estado.planEjecutado = false;
      renderZonasBarras(hechas);
      document.querySelectorAll('.fz').forEach((el) => el.classList.toggle('activa', el.dataset.z === p.zona));
    }
    $('kCrit').textContent = fmt(p.criticos);
    await esperar(260);
  }
  estado.planEjecutado = true;
  casas.forEach(pintarCasa); actualizarIndicadores(); renderLista(); renderZonasBarras(); actualizarChips();
  toast(`Plan completo: ${plan.meta.criticos_que_bajan_de_nivel} de ${plan.meta.criticos_antes} críticos bajan de nivel`, 4000);
  $('btnPlan').disabled = false; $('btnPlan').textContent = '↺ Ver antes del plan';
  window.parent.postMessage({
  tipo: 'PLAN_ACTUALIZADO',
  ejecutado: true
}, window.location.origin);
};


window.addEventListener('message', (evento) => {

  if (evento.origin !== window.location.origin) return;
  if (evento.source !== window.parent) return;


if (evento.data?.tipo === 'SINCRONIZAR_ROL') {

  const nuevoRol = evento.data.rol;

  if (!['funcionario', 'publico'].includes(nuevoRol)) return;

  if (estado.rol !== nuevoRol) {
    cambiarRol(nuevoRol);
  }

  return;
}

if (evento.data?.tipo === 'LIMPIAR_PLAN_PRESUPUESTAL') {

  if (modoPresupuestal) {

    modoPresupuestal = false;

    zonasFinanciadas.clear();

    actualizarChips();

  }

  return;
}

  if (evento.data?.tipo === 'VISUALIZAR_PLAN_PRESUPUESTAL') {

    const planParcial = evento.data.plan;

    if (!planParcial || !Array.isArray(planParcial.zonas)) return;

    modoPresupuestal = true;

    zonasFinanciadas = new Set(planParcial.zonas);

    estado.amenaza = 'todas';

    estado.planEjecutado = false;

    casas.forEach(pintarCasa);

    aplicarFiltros();

    actualizarIndicadores();

    actualizarChips();

    toast(
      `Plan presupuestal: ${planParcial.intervenciones} intervenciones financiables en ${zonasFinanciadas.size} zonas`,
      5000
    );

    return;
  }

  if (evento.data?.tipo !== 'EJECUTAR_PLAN') return;

  modoPresupuestal = false;
  zonasFinanciadas.clear();
  actualizarChips();

  const boton = document.getElementById('btnPlan');

  if (boton && !boton.disabled) {
    boton.click();
  }

});



// ======================= 10. ALERTAS POR LLUVIA (motor del equipo) =======================
let lluviaMax = [], nivelMax = [];
function prepararLluvia() {
  const zs = Object.keys(alertas.lluvia_por_zona);
  lluviaMax = alertas.horas.map((_, i) => Math.max(...zs.map((z) => alertas.lluvia_por_zona[z][i] || 0)));
  nivelMax = alertas.horas.map((_, i) => Math.max(...Object.values(alertas.nivel_por_zona).map((s) => s[i] || 0)));
  const r = alertas.resumen;
  $('lluviaValid').textContent = `${r.episodios} episodios de alerta · anticipó ${r.emergencias_detectadas} de ${r.emergencias_del_periodo} emergencias reales de septiembre · ${fmt(r.hogares_notificados)} notificaciones simuladas, solo a hogares que aceptaron`;
  dibujarGrafico();
  $('graficoLluvia').onclick = (e) => { const r2 = e.target.getBoundingClientRect(); ponerHora(Math.round(((e.clientX - r2.left) / r2.width) * (alertas.horas.length - 1))); };
}
function dibujarGrafico() {
  const cv = $('graficoLluvia'), dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = 90;
  cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr); g.clearRect(0, 0, w, h);
  const n = lluviaMax.length, mx = Math.max(...lluviaMax, 1), bw = w / n;
  nivelMax.forEach((v, i) => { if (v) { g.fillStyle = COLOR_ALERTA[v] + '33'; g.fillRect(i * bw, 0, Math.ceil(bw), h - 14); } });
  lluviaMax.forEach((v, i) => { g.fillStyle = '#3b82f6'; const bh = (v / mx) * (h - 20); g.fillRect(i * bw, h - 14 - bh, Math.max(1, bw), bh); });
  g.fillStyle = '#9ca3af'; g.font = '10px Inter';
  [1, 8, 15, 22, 29].forEach((d) => g.fillText(`${d} sep`, ((d - 1) * 24 / n) * w, h - 2));
  const x = (estado.hora / (n - 1)) * w; g.fillStyle = '#111827'; g.fillRect(x - 1, 0, 2, h - 14);
}
function ponerHora(i) {
  estado.hora = Math.max(0, Math.min(alertas.horas.length - 1, i));
  const h = alertas.horas[estado.hora];
  $('lluviaHora').textContent = `${h.slice(8, 10)} sep · ${h.slice(11, 16)}`;
  $('lluviaSub').textContent = `${coma(lluviaMax[estado.hora])} mm/h en la estación más lluviosa`;
  const activas = Object.entries(alertas.nivel_por_zona).filter(([, s]) => s[estado.hora] > 0).sort((a, b) => b[1][estado.hora] - a[1][estado.hora]);
  Object.keys(alertas.nivel_por_zona).forEach((z) => map.setFeatureState({ source: 'zonas', id: z }, { alerta: alertas.nivel_por_zona[z][estado.hora] || 0 }));
  $('chipsAlerta').innerHTML = activas.length ? activas.map(([z, s]) => `<span style="background:${COLOR_ALERTA[s[estado.hora]]}22;color:${s[estado.hora] === 1 ? '#a16207' : COLOR_ALERTA[s[estado.hora]]}">${z} · ${NOMBRE_ALERTA[s[estado.hora]]}</span>`).join('') : '<span style="background:#f3f4f6;color:#6b7280">Sin alertas</span>';
  const envio = alertas.notificaciones.filter((nt) => nt.envio.slice(0, 13) === h.replace('T', ' ').slice(0, 13));
  if (envio.length) toast(`📲 ${envio.map((nt) => `${nt.id_zona}: alerta ${nt.nivel.toLowerCase()} a ${nt.hogares_notificados} hogares`).join(' · ')}`, 2500);
  dibujarGrafico(); actualizarChips();
}
$('btnLluvia').onclick = async () => {
  if (estado.lluvia) { estado.lluvia = false; return; }
  estado.lluvia = true; $('btnLluvia').textContent = '■ Detener';
  if (estado.hora >= alertas.horas.length - 1) estado.hora = 0;
  for (let i = estado.hora; i < alertas.horas.length && estado.lluvia; i++) {
    ponerHora(i);
    await esperar(nivelMax[i] ? 90 : 25);
  }
  estado.lluvia = false; $('btnLluvia').textContent = '▶ Reproducir';
};
function limpiarAlertas() { if (estado.hora) ponerHora(0); }

window.addEventListener('message', (evento) => {

  if (evento.origin !== window.location.origin) return;
  if (evento.source !== window.parent) return;

  if (evento.data?.tipo !== 'MOSTRAR_ALERTAS') return;

  const hora = Number(evento.data.hora);

  if (!Number.isInteger(hora)) return;

  if (!map || !map.getSource('zonas')) return;

  if (!alertas?.horas?.length) return;

  estado.lluvia = false;
  estado.amenaza = 'todas';

  document.getElementById('txtAmenaza').textContent =
    'Todas las amenazas';

  cerrarLateral();

  aplicarFiltros();

  ponerHora(hora);

});



// ======================= VOZ: escuchar resultados (para quien no sabe leer) =======================
// Usa la voz del navegador (Web Speech API): gratis, sin internet ni cuentas.
let vozES = null;
function elegirVoz() {
  const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  vozES = ['es-CO', 'es-US', 'es-MX', 'es-419', 'es-ES'].map((l) => vs.find((v) => v.lang === l)).find(Boolean) || vs.find((v) => v.lang.startsWith('es')) || null;
}
if (window.speechSynthesis) { elegirVoz(); speechSynthesis.onvoiceschanged = elegirVoz; }
function callar() { if (window.speechSynthesis) speechSynthesis.cancel(); document.querySelectorAll('.btn-voz').forEach((b) => { b.textContent = '🔊 Escuchar'; }); }
function hablar(texto, boton) {
  if (!window.speechSynthesis) { toast('Este navegador no tiene voz. Use Chrome o Edge.', 3000); return; }
  if (speechSynthesis.speaking) { callar(); return; }
  const u = new SpeechSynthesisUtterance(texto);
  u.lang = 'es-CO'; if (vozES) u.voice = vozES; u.rate = 0.95;
  u.onend = callar; u.onerror = callar;
  if (boton) boton.textContent = '■ Detener';
  speechSynthesis.speak(u);
}
const entero = (n) => Math.round(n);
const listaMedidas = (m) => (m || '').split(/[;,|]/).map((x) => x.trim()).filter(Boolean);
const FRASE_MEDIDA = { reubicar: 'trasladar a la familia a una vivienda segura', mitigar: 'hacer una obra de protección en la zona', mejorar: 'reforzar la vivienda',
  vigilar: 'hacer una visita técnica', comunicar: 'avisar a la familia y practicar cómo evacuar' };
const FRASE_AMENAZA = { inundacion: 'inundación por desbordamiento del arroyo', deslizamiento: 'deslizamiento de tierra', incendio_forestal: 'incendio de la vegetación cercana' };
function textoCasa(c) {
  const ms = listaMedidas(c.medidas).map((m) => FRASE_MEDIDA[m] || m);
  const ninos = c.menores_5 ? `, entre ellas ${c.menores_5} ${c.menores_5 === 1 ? 'niño menor' : 'niños menores'} de cinco años` : '';
  const mayores = c.adultos_mayores ? ` y ${c.adultos_mayores} ${c.adultos_mayores === 1 ? 'adulto mayor' : 'adultos mayores'}` : '';
  return `Vivienda del barrio ${c.barrio}. Su riesgo es ${c.nivel.toLowerCase()}: ${entero(c.puntaje)} de 100. `
    + `Está en una zona con peligro de ${FRASE_AMENAZA[c.tipo_amenaza]}. Aquí viven ${c.num_personas} personas${ninos}${mayores}. `
    + (ms.length ? `El plan de prevención propone ${ms.join(', y ')}. ` : '')
    + (/reubic/i.test(c.nivel_despues) ? 'Con el plan, la familia quedaría fuera de peligro en una vivienda segura. '
      : `Con el plan, su riesgo bajaría a ${entero(c.puntaje_despues)} de 100, nivel ${c.nivel_despues.toLowerCase()}. `)
    + `Si llueve fuerte, aléjese del cauce y siga las indicaciones de la línea de emergencias.`;
}
function textoZona(z) {
  const pub = zonasPublico.find((x) => x.id_zona === z.id_zona) || {};
  const cl = { alta: 'alta', media: 'media', baja: 'baja' }[claseZona(z.id_zona)];
  return `Zona de los barrios ${z.barrios}. Peligro principal: ${FRASE_AMENAZA[z.tipo_amenaza]}. `
    + `Su prioridad es ${cl}. Aquí hay ${z.inmuebles_zona} viviendas y ${z.personas_zona} personas. `
    + `${pub.inmuebles_critico ?? z.criticos_antes} viviendas están en riesgo crítico, donde viven ${pub.menores_5_criticos ?? 0} niños menores de cinco años y ${pub.adultos_mayores_criticos ?? 0} adultos mayores. `
    + `Esta zona es la número ${z.orden} en el orden de atención del plan de prevención. `
    + `Con el plan, las viviendas en riesgo crítico pasarían de ${z.criticos_antes} a ${z.criticos_despues}. `
    + `Si vive aquí, inscríbase para recibir alertas y conozca su punto de encuentro.`;
}
function textoAlerta() {
  const activas = Object.entries(alertas.nivel_por_zona).filter(([, s]) => s[estado.hora] > 0);
  if (!activas.length) return 'En este momento no hay alertas por lluvia.';
  return activas.map(([z, s]) => {
    const n = alertas.notificaciones.find((x) => x.id_zona === z);
    return n && s[estado.hora] >= 2 ? n.alerta_general_de_zona.replace('Anticipa BAQ: ', '')
      : `Alerta ${NOMBRE_ALERTA[s[estado.hora]].toLowerCase()} en ${alertas.nombres[z] || z}. Esté atento a la lluvia.`;
  }).join(' ');
}
window.hablarCasa = (b) => estado.seleccion && hablar(textoCasa(estado.seleccion), b);
window.hablarZona = (id, b) => hablar(textoZona(planZonas.find((x) => x.id_zona === id)), b);

// ======================= ARRANQUE =======================
(async () => {
  const [, , limite] = await Promise.all([crearMapa(), cargarDatos(), cargarLimite()]);
  try { ambiente(); } catch (e) { console.warn(e); }
  try { satelite(); } catch (e) { console.warn('Sin satélite', e); }
  try { edificios3D(); } catch (e) { console.warn('Sin edificios 3D', e); }
  dibujarLimite(limite);
  dibujarCapas();
  llenarSelect('fLocalidad', casas.map((c) => c.localidad));
  llenarSelect('fBarrio', casas.map((c) => c.barrio));
  llenarSelect('fZona', casas.map((c) => c.id_zona));
  menus(); controlesCamara(); renderPlan(); aplicarFiltros(); prepararLluvia(); ponerHora(0); ajustarPadding();
  window.addEventListener('resize', dibujarGrafico);
  $('btnVozAlerta').onclick = () => hablar(textoAlerta());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('lateral').classList.contains('oculto')) cerrarYVolver(); });
})();
