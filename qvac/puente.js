// Puente QVAC de Anticipa — conecta el mapa con la IA de QVAC sin exponer el token.
//
//   Navegador (mapa, :8000) ──► Puente (este archivo, :8787) ──► QVAC local en este equipo (:11435)
//                                                            └─► o servidor QVAC Fabric de la organización (con token)
//
// - El token vive solo en qvac/.env (nunca en el navegador ni en el repositorio).
// - Cero nubes comerciales: solo QVAC local o el servidor QVAC Fabric del evento.
// - Sin dependencias: solo módulos de Node (http/https).
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { rutasCuentas } from './cuentas.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const env = {};
try {
  for (const l of fs.readFileSync(path.join(aqui, '.env'), 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !l.trim().startsWith('#')) env[m[1]] = m[2];
  }
} catch (e) { /* sin .env: solo modo local */ }
// En la nube (Render) la configuración llega como variables de entorno, no como archivo .env
for (const k of ['QVAC_TOKEN', 'QVAC_SERVIDOR', 'QVAC_MODO', 'QVAC_ACEPTAR_CERTIFICADO', 'QVAC_MODELO_SERVIDOR',
  'WHISPER_MODELO', 'WHISPER_DESACTIVADO', 'FUNCIONARIOS', 'ORIGENES', 'PUENTE_PUERTO']) {
  if (process.env[k]) env[k] = process.env[k];
}
const EN_LA_NUBE = Boolean(process.env.PORT);

const CFG = {
  puerto: Number(process.env.PORT || env.PUENTE_PUERTO || 8787),
  modo: (env.QVAC_MODO || 'auto').toLowerCase(),                 // auto | local | servidor
  local: env.QVAC_LOCAL || 'http://127.0.0.1:11435',
  modeloLocal: env.QVAC_MODELO_LOCAL || 'anticipa',               // alias de qvac.config.json
  servidor: (env.QVAC_SERVIDOR || 'https://64.226.114.64').replace(/\/$/, ''),
  token: env.QVAC_TOKEN || '',
  modeloServidor: env.QVAC_MODELO_SERVIDOR || '',                 // vacío = el modelo por defecto del servidor
  aceptarCert: /^(1|true|si|sí)$/i.test(env.QVAC_ACEPTAR_CERTIFICADO || 'false'),
  origenes: (env.ORIGENES || 'http://localhost:8000,http://127.0.0.1:8000,http://localhost:5173,http://127.0.0.1:5173').split(',').map((s) => s.trim()),
};

function pedir(url, { method = 'GET', headers = {}, body = null, timeout = 4000 } = {}) {
  const u = new URL(url), lib = u.protocol === 'https:' ? https : http;
  return new Promise((ok, mal) => {
    const req = lib.request(u, { method, headers, timeout, rejectUnauthorized: !CFG.aceptarCert }, ok);
    req.on('timeout', () => req.destroy(new Error('tiempo agotado')));
    req.on('error', mal);
    if (body) req.write(body);
    req.end();
  });
}
async function disponible(url, headers) {
  try { const r = await pedir(url, { headers, timeout: 2500 }); r.resume(); return r.statusCode < 500; } catch (e) { return false; }
}

// Decide a dónde va la inferencia
async function destino() {
  const auth = CFG.token ? { Authorization: `Bearer ${CFG.token}` } : {};
  const local = { tipo: 'local', base: CFG.local, modelo: CFG.modeloLocal, headers: {}, etiqueta: 'QVAC local en este equipo' };
  const servidor = { tipo: 'servidor', base: CFG.servidor, modelo: CFG.modeloServidor, headers: auth, etiqueta: 'Servidor QVAC Fabric de la organización' };
  if (CFG.modo === 'local') return (await disponible(`${CFG.local}/v1/models`)) ? local : null;
  if (CFG.modo === 'servidor') return CFG.token ? servidor : null;
  if (await disponible(`${CFG.local}/v1/models`)) return local;
  return CFG.token ? servidor : null;
}


// Micrófono: Whisper de QVAC corriendo en ESTE equipo (el audio nunca sale a internet).
let whisper = null;
async function modeloWhisper() {
  if (/^(1|true|si|sí)$/i.test(env.WHISPER_DESACTIVADO || '')) throw new Error('micrófono desactivado en este servidor (WHISPER_DESACTIVADO)');
  if (!whisper) {
    whisper = (async () => {
      const sdk = await import('@qvac/sdk');
      // Modelo multilingüe "small": entiende mucho mejor el español que "tiny".
      // Se puede cambiar en .env con WHISPER_MODELO (WHISPER_BASE_Q8_0 es más liviano).
      const nombre = env.WHISPER_MODELO || 'WHISPER_SMALL_Q8_0';
      const src = sdk[nombre] || sdk.WHISPER_TINY;
      console.log(`Cargando Whisper de QVAC (${sdk[nombre] ? nombre : 'WHISPER_TINY'}; la primera vez descarga el modelo)…`);
      const modelId = await sdk.loadModel({
        modelSrc: src,
        modelType: 'whisper',
        modelConfig: { audio_format: 'f32le', language: env.WHISPER_IDIOMA || 'es', translate: false, temperature: 0.0 },
      });
      console.log('Whisper listo.');
      return { sdk, modelId };
    })().catch((e) => { whisper = null; throw e; });
  }
  return whisper;
}

function cors(req, res) {
  const o = req.headers.origin;
  if (o && CFG.origenes.includes(o)) res.setHeader('Access-Control-Allow-Origin', o);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}

const usos = new Map();
function dentroDelLimite(req) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const ahora = Date.now();
  const lista = (usos.get(ip) || []).filter((t) => ahora - t < 60000);
  lista.push(ahora); usos.set(ip, lista);
  return lista.length <= 40;
}

const servidor = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  // Límite de uso para que nadie gaste el token desde afuera: 40 peticiones de IA por minuto por IP
  if (req.method === 'POST' && (req.url === '/v1/chat/completions' || req.url === '/transcribir') && !dentroDelLimite(req)) {
    res.writeHead(429, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Demasiadas peticiones, espere un momento.' }));
  }

  // Inicio de sesión, suscripciones y notificaciones (base de datos local SQLite)
  if (await rutasCuentas(req, res, { carpeta: aqui, env })) return;

  if (req.method === 'GET' && req.url === '/estado') {
    const d = await destino();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(d ? { activo: true, tipo: d.tipo, etiqueta: d.etiqueta } : { activo: false }));
  }


  if (req.method === 'POST' && req.url === '/transcribir') {
    const partes = [];
    for await (const trozo of req) partes.push(trozo);
    const archivo = path.join(os.tmpdir(), `anticipa-${Date.now()}.wav`);
    const t0 = Date.now();
    try {
      fs.writeFileSync(archivo, Buffer.concat(partes));
      const { sdk, modelId } = await modeloWhisper();
      const t1 = Date.now();
      const texto = String(await sdk.transcribe({
        modelId, audioChunk: archivo,
        prompt: 'Barranquilla. Calle 24 número 1-97, Carrera 36B número 7C-26, barrio El Porvenir, La Esperanza, Las Garzas. Inundación, arroyo, ficha de riesgo.',
      })).trim();
      console.log(`  (modelo listo en ${((t1 - t0) / 1000).toFixed(1)} s · transcripción ${((Date.now() - t1) / 1000).toFixed(1)} s)`);
      console.log(`🎤 transcrito con QVAC Whisper (local) en ${((Date.now() - t0) / 1000).toFixed(1)} s: "${texto}"`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ texto }));
    } catch (e) {
      console.error('  ✗ transcripción:', e.message);
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    } finally { fs.rm(archivo, () => {}); }
    return;
  }

  if (req.method === 'POST' && req.url === '/v1/chat/completions') {
    let cuerpo = '';
    for await (const trozo of req) cuerpo += trozo;
    const d = await destino();
    if (!d) { res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end('{"error":"QVAC no disponible"}'); }
    const json = JSON.parse(cuerpo || '{}');
    if (d.modelo) json.model = d.modelo; else delete json.model;
    const salida = JSON.stringify(json);
    const t0 = Date.now();
    console.log(`→ ${new Date().toLocaleTimeString()} · inferencia en: ${d.etiqueta}`);
    try {
      const r = await pedir(`${d.base}/v1/chat/completions`, {
        method: 'POST', timeout: 120000, body: salida,
        headers: { ...d.headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(salida) },
      });
      if (r.statusCode >= 400) {
        let err = '';
        for await (const t of r) err += t;
        console.error(`  ✗ el servidor QVAC respondió ${r.statusCode}: ${err.slice(0, 500)}`);
        res.writeHead(r.statusCode, { 'Content-Type': 'application/json' });
        return res.end(err || JSON.stringify({ error: `QVAC ${r.statusCode}` }));
      }
      res.writeHead(r.statusCode, { 'Content-Type': r.headers['content-type'] || 'application/json', 'Cache-Control': 'no-cache' });
      r.pipe(res);
      r.on('end', () => console.log(`  ✓ respuesta en ${((Date.now() - t0) / 1000).toFixed(1)} s (${d.tipo})`));
    } catch (e) {
      console.error('  ✗ error:', e.message);
      if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  servirPagina(req, res);
});

// La página (React compilada en anticipa-baq/dist) se sirve desde el mismo puente:
// una sola dirección para la página y la IA, sin CORS.
const DIST = path.resolve(aqui, '..', 'anticipa-baq', 'dist');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.geojson': 'application/geo+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
function servirPagina(req, res) {
  if (req.method !== 'GET' || !fs.existsSync(DIST)) { res.writeHead(404); return res.end(); }
  let ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let archivo = path.resolve(DIST, '.' + ruta);
  if (!archivo.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(archivo) && fs.statSync(archivo).isDirectory()) archivo = path.join(archivo, 'index.html');
  if (!fs.existsSync(archivo)) archivo = path.join(DIST, 'index.html');            // rutas de la app
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream' });
  fs.createReadStream(archivo).pipe(res);
}

servidor.listen(CFG.puerto, EN_LA_NUBE ? '0.0.0.0' : '127.0.0.1', async () => {
  const d = await destino();
  console.log(`Puente QVAC de Anticipa en http://${EN_LA_NUBE ? '0.0.0.0' : '127.0.0.1'}:${CFG.puerto}`);
  if (fs.existsSync(DIST)) console.log(`Página servida desde el puente: abra http://localhost:${CFG.puerto}`);
  console.log(`Modo: ${CFG.modo} · destino actual: ${d ? d.etiqueta : 'NINGUNO (prenda QVAC local o ponga QVAC_TOKEN en .env)'}`);
  if (CFG.token) console.log('Token de QVAC cargado (no se muestra).');
  // Precarga Whisper al arrancar para que el micrófono responda rápido desde el primer uso.
  modeloWhisper().catch((e) => console.log('Micrófono no disponible (Whisper):', e.message));
});
