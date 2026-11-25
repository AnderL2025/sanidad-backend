/**
 * SOLO PARA PRUEBAS LOCALES: imita las rutas del ERP agronómico que usa Sanidad mientras el ERP
 * real no esté en esta PC. Cuando exista, no se arranca y no hay nada que cambiar en la app.
 *
 * NO ESCRIBE EN LA BASE: lee tareas, insumos, lotes y plantas reales; el estado de las tareas y el
 * gasto de stock quedan en memoria y se pierden al cerrarlo (los datos del ERP no se tocan).
 *
 * Uso:  DB_PASSWORD=... DB_NAME=guanabana_prueba [AUTH_URL=http://localhost:3001] [PUERTO=3006]
 *       [SIM_REINSPECCION=39:16] [SIM_PRUEBAS=1] [SIM_USUARIO=12] node scripts/erp-simulado.js
 *
 * SIM_PRUEBAS=<lote>,<lote>... arma al arrancar, con las afectaciones reales de la base, labores de prueba
 * para el usuario SIM_USUARIO (por defecto 12, estudiante9):
 *   - un "Tratamiento Fitosanitario" por cada afectación Por tratar, con insumo planificado;
 *   - una "Inspeccion Fitosanitaria" por planta con reinspección pendiente (tratada sin reinspeccionar, o
 *     su último seguimiento + SIM_DIAS días, 15 por defecto, ya venció);
 *   - una "Inspeccion Fitosanitaria" de todo el lote por cada lote de la lista.
 * Cada labor usa el id de una TAREA REAL del mismo lote, porque la base solo acepta tarea_id que existan
 * (llave foránea y trigger del contrato). Prefiere las tareas de Sanidad del usuario; si no alcanzan, usa
 * otras tareas reales del lote, aunque sean de otro usuario o de otro módulo, y lo avisa al arrancar. Si
 * en un lote no hay ninguna disponible, esa labor no se ofrece. Todo en memoria: al finalizar una labor
 * desaparece y al reiniciar el simulador vuelve a armarse con los datos de ese momento.
 * SIM_REINSPECCION=<tarea>:<planta> muestra esa tarea de inspección como pendiente y sobre esa planta,
 * porque el ERP real es quien planifica las reinspecciones y aquí no se pueden crear tareas.
 *
 * Fotos de evidencia (v13): POST/GET /evidencias, GET /evidencias/:id/archivo, DELETE y PATCH …/ocultar, más
 * GET /tipos-tarea y fotos_minimas en cada tarea. Ver scripts/erp-simulado-evidencias.js (SIM_UPLOADS, SIM_SIN_V13…).
 */
const http = require('http');
const { Pool } = require('pg');
const { crearEvidencias } = require('./erp-simulado-evidencias');

const AUTH_URL = (process.env.AUTH_URL || 'http://localhost:3001').replace(/\/+$/, '');
const PUERTO = +(process.env.PUERTO || 3006);
const [reTarea, rePlanta] = (process.env.SIM_REINSPECCION || '').split(':').map(Number);
const lotesPrueba = (process.env.SIM_PRUEBAS || '').split(',').map(Number).filter((n) => n > 0);
const conPruebas = (process.env.SIM_PRUEBAS || '').trim() !== '';
const USUARIO = +(process.env.SIM_USUARIO || 12);
const DIAS = +(process.env.SIM_DIAS || 15);
const virtuales = new Map(); // id de la tarea real usada → labor de prueba

const db = new Pool({
  host: process.env.DB_HOST || 'localhost', port: +(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
});
const q = async (s, p) => (await db.query(s, p)).rows;

const estados = new Map(); // tarea → estado simulado
const gastos = new Map(); // "tarea:insumo" → cantidad (repetir la llamada la corrige, como en el ERP)
if (reTarea) estados.set(reTarea, 'PENDIENTE');

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const error = (res, code, message) => json(res, code, { success: false, statusCode: code, message, timestamp: new Date().toISOString() });
const evidencias = crearEvidencias({ q, json: (...a) => json(...a), error: (...a) => error(...a), estadoTarea: (id) => estados.get(id) });
const fotosMinimas = new Map(); // nombre del tipo de tarea → fotos_minimas
const cuerpo = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { try { ok(JSON.parse(d || '{}')); } catch { ok({}); } }); });

async function sesion(req) {
  const r = await fetch(`${AUTH_URL}/auth/me`, { headers: { authorization: req.headers.authorization || '' } });
  return r.ok ? r.json() : null;
}

const SELECT_TAREA = `
  SELECT t.id, t.estado::text AS estado, t.lote_id, t.planta_id, t.usuario_id, t.fecha_inicio::text, t.fecha_fin::text, t.observacion,
         t.planificacion_id, tt.nombre_tarea AS tipo, tt.app_registro::text AS app_registro, l.nombre_lote AS lote, l.codigo_lote,
         tt.fotos_minimas
    FROM tareas t JOIN tipos_tarea tt ON tt.id = t.tipo_tarea_id JOIN lotes l ON l.id = t.lote_id`;

const hoyEcuador = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

/** Labor de prueba con el mismo formato que una tarea del ERP. */
function laborVirtual(v) {
  return {
    id: v.id, estado: estados.get(v.id) ?? 'PENDIENTE', lote_id: v.lote, lote: v.nombreLote, codigo_lote: v.codigoLote,
    usuario_id: USUARIO, tipo: v.clase === 'TRATAMIENTO' ? 'Tratamiento Fitosanitario' : 'Inspeccion Fitosanitaria', app_registro: 'SANIDAD',
    fecha_inicio: hoyEcuador(), fecha_fin: hoyEcuador(), observacion: v.texto, plantas: v.plantas, insumos: v.insumo ? [v.insumo] : [],
    fotos_minimas: fotosMinimas.get(v.clase === 'TRATAMIENTO' ? 'Tratamiento Fitosanitario' : 'Inspeccion Fitosanitaria') ?? 0,
  };
}

/** Insumo para tratar una ficha: el de un tratamiento del catálogo enlazado a ella o, si no hay, uno por tipo. */
async function insumoPara(a) {
  const [c] = await q(
    `SELECT i.id AS insumo_id, i.nombre, i.unidad FROM fito_catalogo f JOIN insumos i ON i.id = f.insumo_id
      WHERE f.tipo = 'TRATAMIENTO' AND f.estado = 'ACTIVO' AND $1 = ANY(f.relacionados) ORDER BY f.id LIMIT 1`, [a.catalogo_id]);
  const [i] = c ? [c] : await q(
    `SELECT id AS insumo_id, nombre, unidad FROM insumos WHERE estado::text = 'ACTIVO' AND nombre ILIKE $1 ORDER BY id LIMIT 1`,
    [a.tipo === 'PLAGA' ? '%insecticida%' : '%fungicida%']);
  return i ? { ...i, cantidad_planificada: 0.2 } : null;
}

/** Tratada sin reinspeccionar, o su último seguimiento + DIAS ya venció. */
async function reinspeccionPendiente(afectacionId) {
  const ev = await q(
    `SELECT tipo_evento, fecha FROM fito_afectaciones WHERE afectacion_id = $1 AND estado <> 'ANULADO' ORDER BY fecha, id`, [afectacionId]);
  const ultimo = ev[ev.length - 1];
  if (!ultimo) return false;
  if (ultimo.tipo_evento === 'TRATAMIENTO') return true;
  return new Date(ultimo.fecha).getTime() + DIAS * 86400e3 <= Date.now();
}

/** Arma las labores de prueba con las afectaciones reales y les asigna tareas reales del mismo lote. Solo lee. */
async function prepararLabores() {
  const lotes = new Map((await q('SELECT id, codigo_lote, nombre_lote FROM lotes')).map((l) => [l.id, l]));
  const afs = await q(
    `SELECT v.afectacion_id, v.planta_id, v.lote_id, v.catalogo_id, v.estado_afectacion AS estado, v.severidad,
            p.codigo_planta, c.nombre_comun, c.tipo
       FROM v_fito_afectaciones_estado v JOIN plantas p ON p.id = v.planta_id JOIN fito_catalogo c ON c.id = v.catalogo_id
      WHERE v.estado_afectacion IN ('ABIERTA', 'EN_SEGUIMIENTO') ORDER BY v.lote_id, p.codigo_planta, v.afectacion_id`);
  const pedidas = [];
  for (const a of afs.filter((x) => x.estado === 'ABIERTA')) {
    pedidas.push({ clase: 'TRATAMIENTO', lote: a.lote_id, plantas: [{ id: a.planta_id, codigo_planta: a.codigo_planta }],
      insumo: await insumoPara(a), texto: `Tratar ${a.nombre_comun} (afectación ${a.afectacion_id})`, detalle: `${a.codigo_planta} ${a.nombre_comun}` });
  }
  const porPlanta = new Map();
  for (const a of afs.filter((x) => x.estado === 'EN_SEGUIMIENTO')) {
    if (!(await reinspeccionPendiente(a.afectacion_id))) continue;
    const g = porPlanta.get(a.planta_id) ?? { lote: a.lote_id, codigo: a.codigo_planta, nombres: [] };
    g.nombres.push(`${a.nombre_comun} (afectación ${a.afectacion_id})`);
    porPlanta.set(a.planta_id, g);
  }
  for (const [planta, g] of porPlanta) {
    pedidas.push({ clase: 'INSPECCION', lote: g.lote, plantas: [{ id: planta, codigo_planta: g.codigo }],
      texto: `Reinspeccionar ${g.nombres.join(', ')}`, detalle: `${g.codigo} ${g.nombres.join(', ')}` });
  }
  for (const lote of lotesPrueba) {
    if (!lotes.has(lote)) { console.log(`SIM_PRUEBAS: el lote ${lote} no existe; se ignora`); continue; }
    pedidas.push({ clase: 'INSPECCION', lote, plantas: [], texto: 'Inspección de todo el lote', detalle: `todo el lote ${lotes.get(lote).codigo_lote}` });
  }

  const tareas = await q(
    `SELECT t.id, t.lote_id, t.usuario_id, tt.nombre_tarea, tt.app_registro::text AS app, u.correo
       FROM tareas t JOIN tipos_tarea tt ON tt.id = t.tipo_tarea_id LEFT JOIN usuarios u ON u.id = t.usuario_id`);
  const puntos = (t, p) => (t.usuario_id === USUARIO ? 4 : 0) + (t.app === 'SANIDAD' ? 2 : 0) +
    (String(t.nombre_tarea).toUpperCase().includes(p.clase === 'TRATAMIENTO' ? 'TRATAMIENTO' : 'INSPECCION') ? 1 : 0);
  const usadas = new Set();
  // Primero cada tarea propia de Sanidad va a una labor de su mismo tipo; luego se reparte el resto.
  const elegida = new Map();
  for (const p of pedidas) {
    const t = tareas.find((x) => x.lote_id === p.lote && !usadas.has(x.id) && puntos(x, p) === 7);
    if (t) { usadas.add(t.id); elegida.set(p, t); }
  }
  for (const p of pedidas) {
    const t = elegida.get(p) ?? tareas.filter((x) => x.lote_id === p.lote && !usadas.has(x.id)).sort((x, y) => puntos(y, p) - puntos(x, p) || x.id - y.id)[0];
    const nombre = `${p.clase === 'TRATAMIENTO' ? 'Tratamiento' : 'Inspección'} · ${p.detalle}`;
    if (!t) { console.log(`SIM_PRUEBAS: NO se ofrece "${nombre}": no queda ninguna tarea real en el lote ${p.lote}`); continue; }
    usadas.add(t.id);
    const l = lotes.get(p.lote);
    virtuales.set(t.id, { ...p, id: t.id, nombreLote: l.nombre_lote, codigoLote: l.codigo_lote });
    estados.set(t.id, 'PENDIENTE');
    const propia = t.usuario_id === USUARIO && t.app === 'SANIDAD';
    console.log(`SIM_PRUEBAS: labor ${t.id} · ${nombre}` +
      (propia ? '' : `  ⚠ usa la tarea real ${t.id} ("${t.nombre_tarea}", ${t.app}, de ${t.correo ?? 'usuario ' + t.usuario_id})`));
  }
}

async function completar(t) {
  if (virtuales.has(t.id)) return laborVirtual(virtuales.get(t.id));
  const plantaId = t.id === reTarea ? rePlanta : t.planta_id;
  const plantas = plantaId
    ? await q('SELECT id, codigo_planta FROM plantas WHERE id = $1', [plantaId])
    : t.planificacion_id
      ? await q('SELECT p.id, p.codigo_planta FROM planificacion_plantas pp JOIN plantas p ON p.id = pp.planta_id WHERE pp.planificacion_id = $1', [t.planificacion_id])
      : [];
  return conInsumos(t, plantas);
}

async function conInsumos(t, plantas) {
  const insumos = await q(
    `SELECT pi.insumo_id, i.nombre, i.unidad, pi.cantidad_planificada::float
       FROM planificacion_insumos pi JOIN insumos i ON i.id = pi.insumo_id WHERE pi.planificacion_id = $1`, [t.planificacion_id ?? 0]);
  const { planificacion_id, planta_id, ...resto } = t;
  return { ...resto, estado: estados.get(t.id) ?? t.estado, plantas, insumos };
}

async function rutas(req, res, u) {
  const url = new URL(req.url, 'http://x');
  const ruta = url.pathname.replace(/^\/agronomia/, '');
  const m = /^\/tareas\/(\d+)(\/estado|\/insumos)?$/.exec(ruta);

  if (req.method === 'GET' && ruta === '/mis-tareas') {
    // Con SIM_PRUEBAS, las tareas de Sanidad del usuario son solo las labores de prueba.
    const filas = (await q(`${SELECT_TAREA} WHERE t.usuario_id = $1 ORDER BY t.id`, [u.id]))
      .filter((t) => !virtuales.has(t.id) && !(conPruebas && u.id === USUARIO && t.app_registro === 'SANIDAD'));
    const propias = await Promise.all(filas.map(completar));
    const deprueba = u.id === USUARIO ? [...virtuales.values()].map(laborVirtual) : [];
    return json(res, 200, [...propias, ...deprueba]);
  }
  if (req.method === 'GET' && ruta === '/lotes') {
    return json(res, 200, await q(
      `SELECT l.id, l.codigo_lote, l.nombre_lote, l.ubicacion, l.area_hectareas, l.estado,
              (SELECT count(*)::int FROM plantas p WHERE p.lote_id = l.id) AS total_plantas FROM lotes l ORDER BY l.codigo_lote`));
  }
  const pl = /^\/lotes\/(\d+)\/plantas$/.exec(ruta);
  if (req.method === 'GET' && pl) {
    return json(res, 200, await q(
      `SELECT id, lote_id, codigo_planta, to_char(fecha_siembra, 'YYYY-MM-DD') AS fecha_siembra, estado_planta, fila, columna
         FROM plantas WHERE lote_id = $1 ORDER BY codigo_planta`, [pl[1]]));
  }
  if (await evidencias.manejar(req, res, u, ruta, url, cuerpo)) return;
  if (req.method === 'GET' && ruta === '/tipos-tarea') {
    return json(res, 200, await q('SELECT id, nombre_tarea, app_registro::text AS app_registro, consume_insumos, fotos_minimas FROM tipos_tarea ORDER BY id'));
  }
  if (req.method === 'GET' && ruta === '/insumos') {
    const filas = await q('SELECT id, nombre, categoria, unidad, stock_actual::float, stock_minimo::float, estado FROM insumos ORDER BY id');
    const gastado = (id) => [...gastos].filter(([k]) => k.endsWith(`:${id}`)).reduce((a, [, c]) => a + c, 0);
    return json(res, 200, filas.map((i) => ({ ...i, stock_actual: +(i.stock_actual - gastado(i.id)).toFixed(3) })));
  }
  if (!m) return error(res, 404, 'Ruta no encontrada');

  const id = +m[1];
  const [fila] = await q(`${SELECT_TAREA} WHERE t.id = $1`, [id]);
  if (!fila) return error(res, 404, 'La tarea no existe');
  const docente = ['DOCENTE', 'ADMINISTRADOR'].includes(String(u.rol).toUpperCase());
  const duenio = virtuales.has(id) ? USUARIO : fila.usuario_id;
  if (duenio !== u.id && !(docente && req.method === 'GET')) return error(res, 403, 'La tarea es de otro usuario');

  if (req.method === 'GET' && !m[2]) return json(res, 200, await completar(fila));

  if (req.method === 'PATCH' && m[2] === '/estado') {
    const b = await cuerpo(req);
    const orden = ['PENDIENTE', 'EN_PROCESO', 'FINALIZADA'];
    const actual = estados.get(id) ?? fila.estado;
    if (!orden.includes(b.estado)) return error(res, 400, 'Estado no válido');
    if (orden.indexOf(b.estado) <= orden.indexOf(actual)) return error(res, 400, `La tarea ya está ${actual}: el estado solo avanza`);
    estados.set(id, b.estado);
    return json(res, 200, { id, estado: b.estado, fecha_finalizacion: b.fecha_finalizacion ?? null });
  }
  if (req.method === 'POST' && m[2] === '/insumos') {
    const b = await cuerpo(req);
    const [ins] = await q('SELECT stock_actual::float FROM insumos WHERE id = $1', [b.insumo_id]);
    if (!ins) return error(res, 400, 'El insumo no existe');
    if (!(b.cantidad_usada > 0)) return error(res, 400, ['cantidad_usada debe ser mayor que 0']);
    if (b.cantidad_usada > ins.stock_actual) return error(res, 400, 'No hay stock suficiente');
    gastos.set(`${id}:${b.insumo_id}`, b.cantidad_usada);
    return json(res, 201, { tarea_id: id, insumo_id: b.insumo_id, cantidad_usada: b.cantidad_usada });
  }
  return error(res, 404, 'Ruta no encontrada');
}

http.createServer(async (req, res) => {
  try {
    const u = await sesion(req);
    if (!u) return error(res, 401, 'Sesión inválida');
    await rutas(req, res, u);
  } catch (e) { console.error(e); error(res, 500, 'Error del simulador'); }
}).listen(PUERTO, async () => {
  console.log(`ERP SIMULADO en :${PUERTO} (no escribe en la base)`);
  for (const t of await q('SELECT nombre_tarea, fotos_minimas FROM tipos_tarea')) fotosMinimas.set(t.nombre_tarea, t.fotos_minimas);
  await evidencias.iniciar();
  if (conPruebas) {
    await prepararLabores();
    console.log(`SIM_PRUEBAS: ${virtuales.size} labores de prueba para el usuario ${USUARIO}`);
  }
});
