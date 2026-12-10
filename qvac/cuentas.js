// Cuentas, suscripciones a alertas y bandeja de notificaciones de Anticipa.
//
// Base de datos local SQLite (anticipa.db, junto a este archivo) con el módulo
// node:sqlite que trae Node 22. No necesita instalar nada.
//
// Privacidad (Ley 1581 de 2012):
// - Las claves de los funcionarios se guardan con hash (scrypt + sal), nunca en texto.
// - Del celular del ciudadano solo se guarda el número ENMASCARADO y un hash para
//   evitar duplicados: el número completo no queda en la base.
// - Solo se suscribe quien marca la autorización; se guarda la fecha de autorización.
// - Los mensajes de WhatsApp son SIMULADOS (números de prueba), como permite el reto.
import crypto from 'node:crypto';
import path from 'node:path';

const sesiones = new Map();               // token -> { usuario, nombre, rol, vence }
const HORAS_SESION = 8;

let db = null;
async function abrir(carpeta, env) {
  if (db) return db;
  const { DatabaseSync } = await import('node:sqlite');
  db = new DatabaseSync(path.join(carpeta, 'anticipa.db'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS usuarios (
      usuario TEXT PRIMARY KEY, nombre TEXT NOT NULL, rol TEXT NOT NULL CHECK (rol IN ('funcionario')),
      sal TEXT NOT NULL, hash TEXT NOT NULL, creado TEXT NOT NULL);
  `);
  // Versión anterior (solo celular): se reemplaza; eran datos de demostración.
  const cols = db.prepare("SELECT name FROM pragma_table_info('suscripciones')").all().map((c) => c.name);
  if (cols.includes('celular_mascara')) db.exec('DROP TABLE suscripciones; DROP TABLE IF EXISTS notificaciones;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS suscripciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT, id_zona TEXT NOT NULL, barrio TEXT NOT NULL,
      canal TEXT NOT NULL CHECK (canal IN ('whatsapp', 'sms', 'correo')),
      contacto_mascara TEXT NOT NULL, contacto_hash TEXT NOT NULL,
      autoriza_ley1581 INTEGER NOT NULL CHECK (autoriza_ley1581 = 1),
      fecha_autorizacion TEXT NOT NULL, activa INTEGER NOT NULL DEFAULT 1,
      UNIQUE (canal, contacto_hash));
    CREATE TABLE IF NOT EXISTS notificaciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT NOT NULL, id_zona TEXT NOT NULL, nivel TEXT NOT NULL,
      canal TEXT NOT NULL, destino TEXT NOT NULL, asunto TEXT, mensaje TEXT NOT NULL, origen TEXT NOT NULL,
      suscripcion_id INTEGER);
  `);
  // Cuentas de funcionario de demostración: FUNCIONARIOS=usuario:clave:Nombre,usuario2:clave2:Nombre
  const lista = (env.FUNCIONARIOS || 'funcionario:anticipa2026:Funcionario de prevención').split(',');
  const existe = db.prepare('SELECT 1 FROM usuarios WHERE usuario = ?');
  const crear = db.prepare('INSERT INTO usuarios (usuario, nombre, rol, sal, hash, creado) VALUES (?, ?, ?, ?, ?, ?)');
  for (const item of lista) {
    const [usuario, clave, nombre] = item.split(':').map((s) => (s || '').trim());
    if (!usuario || !clave || existe.get(usuario)) continue;
    const sal = crypto.randomBytes(16).toString('hex');
    crear.run(usuario, nombre || usuario, 'funcionario', sal, hashClave(clave, sal), new Date().toISOString());
  }
  return db;
}

const hashClave = (clave, sal) => crypto.scryptSync(clave, sal, 32).toString('hex');
const hashContacto = (n) => crypto.createHash('sha256').update('anticipa:' + n).digest('hex');
const mascaraCelular = (n) => `${n.slice(0, 3)}***${n.slice(-4)}`;
const mascaraCorreo = (c) => { const [u, d] = c.split('@'); return `${u.slice(0, 2)}***@${d}` };
const NOMBRE_CANAL = { whatsapp: 'WhatsApp', sms: 'SMS', correo: 'correo' };
const ahora = () => new Date().toISOString();

async function cuerpo(req) {
  let t = '';
  for await (const c of req) { t += c; if (t.length > 20000) break; }
  try { return JSON.parse(t || '{}'); } catch { return {}; }
}
function json(res, codigo, datos) {
  res.writeHead(codigo, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(datos));
}
function sesionDe(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const s = sesiones.get(token);
  if (!s || s.vence < Date.now()) { sesiones.delete(token); return null; }
  return s;
}

// El mismo aviso, adaptado a cada canal: WhatsApp (completo), SMS (corto, sin tildes) y correo (con asunto).
function mensajeAlerta(canal, nivel, zonaNombre) {
  const que = {
    Amarilla: 'Esté atento a la lluvia y a los avisos.',
    Naranja: 'Prepárese para salir: tenga lista la maleta y los documentos.',
    Roja: 'Vaya al punto de encuentro de su plan familiar. No cruce arroyos.',
  }[nivel] || 'Esté atento a los avisos.'
  const N = nivel.toUpperCase()
  if (canal === 'sms') {
    const corto = { Amarilla: 'Este atento.', Naranja: 'Preparese para salir.', Roja: 'Vaya al punto de encuentro.' }[nivel] || ''
    return { asunto: null, mensaje: `ANTICIPA BAQ: ALERTA ${N} en ${zonaNombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}. ${corto} Emergencias 123`.slice(0, 160) }
  }
  if (canal === 'correo') {
    return {
      asunto: `Alerta ${N}: posible emergencia en ${zonaNombre}`,
      mensaje: `La lluvia superó el umbral de su sector (${zonaNombre}). Nivel de alerta: ${N}.\n\nQué hacer ahora: ${que}\n\nSi el agua sube o ve grietas, salga hacia un lugar seguro. Línea de emergencias: 123.\n\nAnticipa BAQ · Centro de Control Territorial. Usted recibe este correo porque autorizó alertas de riesgo de su barrio (Ley 1581 de 2012).`,
    }
  }
  return { asunto: null, mensaje: `Anticipa BAQ: ALERTA ${N} por posible emergencia en ${zonaNombre}. ${que} Emergencias: 123.` }
}

// Devuelve true si atendió la petición.
export async function rutasCuentas(req, res, { carpeta, env }) {
  const url = new URL(req.url, 'http://x');
  const ruta = url.pathname;
  if (!['/login', '/logout', '/sesion', '/suscribir', '/alertas/ciudadano', '/notificaciones', '/alertas/enviar'].includes(ruta)) return false;
  let base;
  try { base = await abrir(carpeta, env); } catch (e) {
    json(res, 500, { error: `No se pudo abrir la base de datos (se necesita Node 22.13 o más reciente): ${e.message}` });
    return true;
  }

  // ---- Inicio de sesión del funcionario ----
  if (req.method === 'POST' && ruta === '/login') {
    const { usuario = '', clave = '' } = await cuerpo(req);
    const u = base.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(String(usuario).trim());
    const ok = u && crypto.timingSafeEqual(Buffer.from(hashClave(String(clave), u.sal), 'hex'), Buffer.from(u.hash, 'hex'));
    if (!ok) { json(res, 401, { error: 'Usuario o contraseña incorrectos.' }); return true; }
    const token = crypto.randomBytes(24).toString('hex');
    sesiones.set(token, { usuario: u.usuario, nombre: u.nombre, rol: u.rol, vence: Date.now() + HORAS_SESION * 3600e3 });
    console.log(`🔐 sesión iniciada: ${u.usuario} (${u.rol})`);
    json(res, 200, { token, rol: u.rol, nombre: u.nombre });
    return true;
  }
  if (req.method === 'POST' && ruta === '/logout') {
    sesiones.delete((req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    json(res, 200, { ok: true });
    return true;
  }
  if (req.method === 'GET' && ruta === '/sesion') {
    const s = sesionDe(req);
    json(res, s ? 200 : 401, s ? { rol: s.rol, nombre: s.nombre } : { error: 'Sesión vencida' });
    return true;
  }

  // ---- Ciudadano: suscripción a alertas por WhatsApp (simulado) ----
  if (req.method === 'POST' && ruta === '/suscribir') {
    const { id_zona, barrio, canal, contacto, autoriza } = await cuerpo(req);
    if (!['whatsapp', 'sms', 'correo'].includes(canal)) { json(res, 400, { error: 'Escoja cómo quiere recibir las alertas.' }); return true; }
    if (autoriza !== true) { json(res, 400, { error: 'Debe autorizar el uso de sus datos de contacto (Ley 1581).' }); return true; }
    if (!id_zona || !barrio) { json(res, 400, { error: 'Escoja su barrio.' }); return true; }
    let valor, masc;
    if (canal === 'correo') {
      valor = String(contacto || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valor)) { json(res, 400, { error: 'Escriba un correo válido.' }); return true; }
      masc = mascaraCorreo(valor);
    } else {
      valor = String(contacto || '').replace(/\D/g, '').replace(/^57/, '');
      if (!/^3\d{9}$/.test(valor)) { json(res, 400, { error: 'Escriba un celular de 10 dígitos que empiece por 3.' }); return true; }
      masc = mascaraCelular(valor);
    }
    const h = hashContacto(valor);
    base.prepare(`INSERT INTO suscripciones (id_zona, barrio, canal, contacto_mascara, contacto_hash, autoriza_ley1581, fecha_autorizacion)
      VALUES (?, ?, ?, ?, ?, 1, ?) ON CONFLICT(canal, contacto_hash) DO UPDATE SET id_zona = excluded.id_zona, barrio = excluded.barrio,
      activa = 1, fecha_autorizacion = excluded.fecha_autorizacion`).run(id_zona, barrio, canal, masc, h, ahora());
    const s = base.prepare('SELECT id, id_zona, barrio, canal, contacto_mascara FROM suscripciones WHERE canal = ? AND contacto_hash = ?').get(canal, h);
    const conf = canal === 'sms'
      ? { asunto: null, mensaje: `ANTICIPA BAQ: alertas activadas para ${barrio.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}. Para darse de baja responda BAJA.` }
      : canal === 'correo'
        ? { asunto: `Alertas activadas para ${barrio}`, mensaje: `Hola. Desde ahora le avisaremos por correo si la lluvia pone en riesgo su sector (${barrio}).\n\nPuede darse de baja cuando quiera respondiendo BAJA a este correo.\n\nAnticipa BAQ · Centro de Control Territorial.` }
        : { asunto: null, mensaje: `Anticipa BAQ: alertas activadas para ${barrio}. Le avisaremos si la lluvia pone en riesgo su sector. Para darse de baja responda BAJA.` };
    base.prepare('INSERT INTO notificaciones (fecha, id_zona, nivel, canal, destino, asunto, mensaje, origen, suscripcion_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(ahora(), id_zona, 'Confirmación', canal, s.contacto_mascara, conf.asunto, conf.mensaje, 'suscripcion', s.id);
    console.log(`📲 suscripción ${NOMBRE_CANAL[canal]} (simulada): ${s.contacto_mascara} → ${barrio} (${id_zona})`);
    json(res, 200, { id: s.id, id_zona: s.id_zona, barrio: s.barrio, canal: s.canal, contacto: s.contacto_mascara });
    return true;
  }
  // Mensajes que "llegaron" al WhatsApp del ciudadano (solo los suyos)
  if (req.method === 'GET' && ruta === '/alertas/ciudadano') {
    const id = Number(url.searchParams.get('suscripcion'));
    const s = base.prepare('SELECT * FROM suscripciones WHERE id = ? AND activa = 1').get(id);
    if (!s) { json(res, 404, { error: 'Suscripción no encontrada' }); return true; }
    const m = base.prepare('SELECT fecha, nivel, asunto, mensaje FROM notificaciones WHERE suscripcion_id = ? ORDER BY id').all(s.id);
    json(res, 200, { canal: s.canal, mensajes: m });
    return true;
  }

  // ---- Funcionario: bandeja y envío de alertas ----
  const s = sesionDe(req);
  if (!s || s.rol !== 'funcionario') { json(res, 401, { error: 'Solo para funcionarios con sesión iniciada.' }); return true; }

  if (req.method === 'GET' && ruta === '/notificaciones') {
    const lista = base.prepare('SELECT * FROM notificaciones ORDER BY id DESC LIMIT 200').all();
    const porZona = base.prepare('SELECT id_zona, canal, COUNT(*) AS n FROM suscripciones WHERE activa = 1 GROUP BY id_zona, canal').all();
    json(res, 200, { notificaciones: lista, suscriptores_por_zona: porZona });
    return true;
  }
  if (req.method === 'POST' && ruta === '/alertas/enviar') {
    const { id_zona, nivel = 'Naranja', zona_nombre, hogares_autorizados = 0 } = await cuerpo(req);
    if (!id_zona) { json(res, 400, { error: 'Falta la zona.' }); return true; }
    const zonaNombre = zona_nombre || id_zona;
    const ins = base.prepare('INSERT INTO notificaciones (fecha, id_zona, nivel, canal, destino, asunto, mensaje, origen, suscripcion_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const subs = base.prepare('SELECT id, canal, contacto_mascara FROM suscripciones WHERE id_zona = ? AND activa = 1').all(id_zona);
    const f = ahora();
    const cuenta = { whatsapp: 0, sms: 0, correo: 0 };
    for (const x of subs) {
      const m = mensajeAlerta(x.canal, nivel, zonaNombre);
      ins.run(f, id_zona, nivel, x.canal, x.contacto_mascara, m.asunto, m.mensaje, s.usuario, x.id);
      cuenta[x.canal]++;
    }
    const general = mensajeAlerta('whatsapp', nivel, zonaNombre);
    // Hogares del sample con acepta_notificaciones = True: envío agregado, sin datos de cada hogar
    if (hogares_autorizados > 0) ins.run(f, id_zona, nivel, 'censo', `${hogares_autorizados} hogares autorizados del censo`, null, general.mensaje, s.usuario, null);
    ins.run(f, id_zona, nivel, 'alerta de zona', 'Pública (mapa y asistente)', null, general.mensaje, s.usuario, null);
    console.log(`🚨 alerta ${nivel} ${id_zona}: WhatsApp ${cuenta.whatsapp} · SMS ${cuenta.sms} · correo ${cuenta.correo} + ${hogares_autorizados} hogares autorizados (simulado)`);
    const mensaje = general.mensaje;
    json(res, 200, { enviados: subs.length, por_canal: cuenta, hogares_autorizados, mensaje });
    return true;
  }
  json(res, 404, { error: 'Ruta no encontrada' });
  return true;
}
