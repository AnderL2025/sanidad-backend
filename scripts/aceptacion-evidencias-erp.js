/* eslint-disable */
/**
 * Las 12 pruebas de aceptación del contrato «Fotos de evidencia» (García, 23/11 + 24/11) contra el ERP REAL
 * (backend-agronomia de Jenner, rama DEVjenner, puerto 3006) y backend-login real (3001), no el simulador.
 * Ronda «ERP real», Fase 4 (27/11/2026). Repetida el 28/11 contra backend-agronomia cadbc2f (ERP=… para otro puerto).
 *
 * Entorno: backend-login 3001, ERP real 3006 y mi backend 3010, los dos últimos sobre una COPIA de guanabana_prueba v13.
 * Las fotos de prueba se generan con el sharp del propio ERP (JPEG reales: el ERP rechaza los JPEG falsos con 415).
 * ESCRIBE en la copia (eventos y fotos, siempre por las APIs). No escribe nunca en evidencias_foto directamente.
 *
 * Uso: DB_PASSWORD=… node scripts/aceptacion-evidencias-erp.js <base copia> [--salida archivo.md]
 *   CLAVE_PRUEBA_ARCHIVO = ruta de clave-prueba.txt (se lee en memoria, nunca se imprime)
 *   SHARP = ruta del paquete sharp (por defecto el de backend-agronomia en _comparacion)
 */
const fs = require('fs');
const { Client } = require('pg');
const BASE = process.env.BASE || 'http://localhost:3010/api/v1';
const ERP = process.env.ERP || 'http://localhost:3006/agronomia';
const AUTH = process.env.AUTH || 'http://localhost:3001';
const DB_NAME = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : process.env.DB_NAME;
const salida = process.argv.includes('--salida') ? process.argv[process.argv.indexOf('--salida') + 1] : null;
const sharp = require(process.env.SHARP || 'C:/Users/Ander/Documents/_comparacion/backend-agronomia/node_modules/sharp');
const CLAVE = fs.readFileSync(process.env.CLAVE_PRUEBA_ARCHIVO || 'C:/Users/Ander/Downloads/guanabana_prueba (2)/clave-prueba.txt', 'utf8')
  .trim().split(/\r?\n/).pop().trim();

const lineas = [];
const log = (s) => { console.log(s); lineas.push(s); };
const casillas = [];
let ok = 0, fallos = 0;
function verifica(nombre, cond, detalle = '') {
  if (cond) { ok++; log(`  ✔ ${nombre}`); } else { fallos++; log(`  ✘ ${nombre}${detalle ? ' — ' + detalle : ''}`); }
  return !!cond;
}
function casilla(n, texto, paso, nota = '') { casillas.push({ n, texto, paso, nota }); }

async function login(correo) {
  const r = await fetch(`${AUTH}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ correo, password: CLAVE, cliente: 'movil', dispositivo: 'aceptacion-evidencias' }) });
  const j = await r.json().catch(() => ({}));
  if (r.status !== 201 && r.status !== 200) throw new Error(`login ${correo} → ${r.status}`);
  return j.access_token;
}
async function api(method, ruta, tok, body) {
  const r = await fetch(BASE + ruta, { method, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}
async function erpGet(ruta, tok) {
  const r = await fetch(ERP + ruta, { headers: tok ? { authorization: `Bearer ${tok}` } : {} });
  const buf = Buffer.from(await r.arrayBuffer());
  let d = null; try { d = JSON.parse(buf.toString('utf8')); } catch {}
  return { s: r.status, d, buf, tipo: r.headers.get('content-type') };
}
async function subir(tok, campos, archivo, nombre = 'foto.jpg', tipo = 'image/jpeg') {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) if (v !== undefined) fd.append(k, String(v));
  if (archivo) fd.append('archivo', new Blob([archivo], { type: tipo }), nombre);
  const r = await fetch(`${ERP}/evidencias`, { method: 'POST', headers: tok ? { authorization: `Bearer ${tok}` } : {}, body: fd });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}
const uuid = () => crypto.randomUUID();
const ahora = () => new Date().toISOString();
const tomada = () => { // ISO 8601 con la zona de Ecuador, como lo manda la app
  const t = new Date(Date.now() - 5 * 3600e3 - 60e3);
  return t.toISOString().slice(0, 19) + '-05:00';
};

/** «Foto de cámara»: degradado con ruido, ancho × alto, JPEG de calidad alta. semilla cambia los píxeles. */
async function fotoCamara(ancho, alto, semilla = 1, calidad = 92) {
  const raw = Buffer.alloc(ancho * alto * 3);
  let s = semilla * 2654435761 >>> 0;
  for (let y = 0; y < alto; y++) for (let x = 0; x < ancho; x++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const ruido = (s >>> 24) % 24 - 12, i = (y * ancho + x) * 3;
    raw[i] = Math.max(0, Math.min(255, 40 + (x * 120) / ancho + ruido));
    raw[i + 1] = Math.max(0, Math.min(255, 90 + (y * 110) / alto + ruido));
    raw[i + 2] = Math.max(0, Math.min(255, 30 + ((x + y) * 60) / (ancho + alto) + ruido));
  }
  return sharp(raw, { raw: { width: ancho, height: alto, channels: 3 } }).jpeg({ quality: calidad }).toBuffer();
}
/** Lo mismo que hace la app antes de subir: lado mayor 1600 px y JPEG calidad 80, sin EXIF. */
const comprimirComoLaApp = (b) => sharp(b).resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
const medidas = async (b) => { const m = await sharp(b).metadata(); return { ancho: m.width, alto: m.height, exif: m.exif, formato: m.format }; };
/** ¿El bloque EXIF trae el puntero al IFD de GPS (etiqueta 0x8825)? */
const tieneGps = (exif) => !!exif && (exif.includes(Buffer.from([0x88, 0x25])) || exif.includes(Buffer.from([0x25, 0x88])));

(async () => {
  if (!DB_NAME || !/tmp/.test(DB_NAME)) { console.error('Indique la COPIA desechable de la base (su nombre debe contener «tmp»).'); process.exit(2); }
  const db = new Client({ host: process.env.DB_HOST || 'localhost', port: +(process.env.DB_PORT || 5432), user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: DB_NAME });
  await db.connect();
  const q = async (s, p) => (await db.query(s, p)).rows;
  const [{ id: antracnosis }] = await q("SELECT id FROM fito_catalogo WHERE codigo = 'ANTRACNOSIS'");
  const plantas = (await q('SELECT id FROM plantas WHERE lote_id = 1 ORDER BY id DESC LIMIT 30')).map((x) => x.id);
  let pi = 0;
  const fotosAntes = +(await q('SELECT count(*) c FROM evidencias_foto'))[0].c;
  let creadas = 0, borradas = 0;
  const contar = (r) => { if (r.s === 201) creadas++; return r; };

  log(`# Aceptación de fotos de evidencia contra el ERP REAL — ${new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })}`);
  log(`ERP ${ERP} · login ${AUTH} · Sanidad ${BASE} · base ${DB_NAME}`);
  const EST = await login('estudiante9@demo.guanabana.test');
  const OTRO = await login('estudiante1@demo.guanabana.test');
  const DOC = await login('docente2@demo.guanabana.test');
  const detectar = (tok = EST, extra = {}) => { const u = uuid(); return api('POST', '/fitosanitario/afectaciones', tok, { planta_id: plantas[pi++ % plantas.length], catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora(), id_cliente: u, uuid: u, ...extra }); };

  const camara = await fotoCamara(3000, 2250, 1);
  const mCam = await medidas(camara);
  log(`Foto de «cámara» generada: ${mCam.ancho}×${mCam.alto}, ${(camara.length / 1024).toFixed(0)} KB`);

  // ── 1 ──
  log('\n## 1. Tomar una foto, subirla y verla (miniatura y foto grande)');
  const d1 = await detectar();
  const ev1 = d1.d?.evento?.id;
  verifica('Mi backend guarda la DETECCION y devuelve el id del evento', d1.s === 201 && Number.isInteger(ev1), `${d1.s} ${JSON.stringify(d1.d?.evento)}`);
  const app1 = await comprimirComoLaApp(camara);
  const u1 = uuid();
  const f1 = contar(await subir(EST, { uuid: u1, afectacion_evento_id: ev1, tomada_en: tomada() }, app1));
  const p1a = verifica('POST /agronomia/evidencias (multipart, Bearer) → 201 con la ficha', f1.s === 201 && f1.d?.afectacion_evento_id === ev1 && f1.d?.uuid === u1, `${f1.s} ${JSON.stringify(f1.d)}`);
  const l1 = await erpGet(`/evidencias?afectacion_evento_id=${ev1}`, EST);
  const p1b = verifica('GET /evidencias?afectacion_evento_id → la foto aparece', l1.s === 200 && Array.isArray(l1.d) && l1.d.some((f) => f.id === f1.d?.id), `${l1.s}`);
  const grande = await erpGet(`/evidencias/${f1.d?.id}/archivo`, EST);
  const mini = await erpGet(`/evidencias/${f1.d?.id}/archivo?tam=miniatura`, EST);
  const mG = grande.s === 200 ? await medidas(grande.buf) : {};
  const mM = mini.s === 200 ? await medidas(mini.buf) : {};
  const p1c = verifica('Foto grande y miniatura con el mismo Authorization → 200 image/jpeg (miniatura ≤ 320 px)',
    grande.s === 200 && mini.s === 200 && /image\/jpeg/.test(grande.tipo || '') && Math.max(mM.ancho, mM.alto) <= 320,
    `${grande.s}/${mini.s} ${grande.tipo} mini ${mM.ancho}×${mM.alto}`);
  const sinTok = await erpGet(`/evidencias/${f1.d?.id}/archivo`);
  const p1d = verifica('Sin token → 401 (la carpeta no es pública)', sinTok.s === 401, `${sinTok.s}`);
  casilla(1, 'Tomar una foto, subirla y verla (miniatura y foto grande)', p1a && p1b && p1c && p1d, 'API del ERP real; la cámara del teléfono queda para F1');

  // ── 2 ──
  log('\n## 2. La foto guardada pesa menos de 600 KB y mide 1600 px o menos');
  const mApp = await medidas(app1);
  verifica(`Comprimida como la app (1600 px, JPEG 80): ${(app1.length / 1024).toFixed(0)} KB, ${mApp.ancho}×${mApp.alto}`, app1.length < 600 * 1024 && Math.max(mApp.ancho, mApp.alto) <= 1600);
  const p2a = verifica('Guardada en el ERP: < 600 KB y lado mayor ≤ 1600 px', f1.d?.tamano_bytes < 600 * 1024 && Math.max(f1.d?.ancho, f1.d?.alto) <= 1600, JSON.stringify({ b: f1.d?.tamano_bytes, a: f1.d?.ancho, h: f1.d?.alto }));
  const fSin = contar(await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1, tomada_en: tomada() }, camara));
  const p2b = verifica(`Aunque llegue sin comprimir (${mCam.ancho}×${mCam.alto}, ${(camara.length / 1024).toFixed(0)} KB) el ERP la deja en ≤ 1600 px y < 600 KB`,
    fSin.s === 201 && Math.max(fSin.d.ancho, fSin.d.alto) <= 1600 && fSin.d.tamano_bytes < 600 * 1024, `${fSin.s} ${JSON.stringify({ b: fSin.d?.tamano_bytes, a: fSin.d?.ancho, h: fSin.d?.alto })}`);
  casilla(2, 'La foto guardada pesa menos de 600 KB y mide 1600 px o menos en el lado mayor', p2a && p2b, 'con el compresor del teléfono falta F3');

  // ── 3 ──
  log('\n## 3. Subir dos veces la misma foto (mismo uuid)');
  const rep = await subir(EST, { uuid: u1, afectacion_evento_id: ev1, tomada_en: tomada() }, app1);
  const l3 = await erpGet(`/evidencias?afectacion_evento_id=${ev1}`, EST);
  const p3 = verifica('La segunda responde 200 con la MISMA foto y no se duplica', rep.s === 200 && rep.d?.id === f1.d?.id && l3.d.filter((f) => f.uuid === u1).length === 1, `${rep.s} ${rep.d?.id}`);
  const otroArch = await subir(EST, { uuid: u1, afectacion_evento_id: ev1 }, await comprimirComoLaApp(await fotoCamara(1200, 900, 7)));
  verifica('El mismo uuid con OTRO archivo → 409 (no reintentar)', otroArch.s === 409, `${otroArch.s}`);
  casilla(3, 'Subir dos veces la misma foto (mismo uuid) deja una sola foto; la segunda responde 200', p3);

  // ── 4 ──
  log('\n## 4. Sin conexión: evento + 2 fotos; al reconectar, primero el evento y después las 2 fotos');
  const [{ m: maxId }] = await q('SELECT coalesce(max(id), 0) AS m FROM fito_afectaciones');
  const fantasma = await subir(EST, { uuid: uuid(), afectacion_evento_id: maxId + 100000 }, app1);
  const p4a = verifica('Foto de un evento que aún no llegó → 404 (la app la deja en cola y reintenta)', fantasma.s === 404, `${fantasma.s}`);
  const fotoA = await comprimirComoLaApp(await fotoCamara(2000, 1500, 11));
  const fotoB = await comprimirComoLaApp(await fotoCamara(2000, 1500, 12));
  const uA = uuid(), uB = uuid(), tA = tomada(); // tomadas «sin señal»: su uuid y tomada_en ya existen
  const d4 = await detectar(); // al reconectar: primero el evento…
  const ev4 = d4.d?.evento?.id;
  const a4 = contar(await subir(EST, { uuid: uA, afectacion_evento_id: ev4, tomada_en: tA }, fotoA)); // …después las fotos
  const b4 = contar(await subir(EST, { uuid: uB, afectacion_evento_id: ev4, tomada_en: tA }, fotoB));
  const orden = await q(`SELECT a.creado_en AS ev, f.subida_en AS foto FROM fito_afectaciones a JOIN evidencias_foto f ON f.afectacion_evento_id = a.id WHERE a.id = $1`, [ev4 ?? 0]);
  const p4b = verifica('Llegan el evento y las 2 fotos, en ese orden (creado_en del evento ≤ subida_en de cada foto)',
    d4.s === 201 && a4.s === 201 && b4.s === 201 && orden.length === 2 && orden.every((o) => o.ev <= o.foto), `${d4.s} ${a4.s} ${b4.s} ${orden.length}`);
  casilla(4, 'Sin conexión: registrar un evento y tomar 2 fotos; al reconectar llegan el evento y las 2 fotos, en ese orden', p4a && p4b,
    'servidor real: 404 antes y 201 después; el orden de la cola del teléfono lo prueba fotos_test.dart y falta F4 en el teléfono');

  // ── 5 ──
  log('\n## 5. Máximo de 5 fotos visibles por evento');
  const d5 = await detectar();
  const ev5 = d5.d?.evento?.id;
  const cinco = [];
  for (let i = 0; i < 5; i++) cinco.push(contar(await subir(EST, { uuid: uuid(), afectacion_evento_id: ev5 }, await comprimirComoLaApp(await fotoCamara(800, 600, 50 + i)))));
  const sexta = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev5 }, await comprimirComoLaApp(await fotoCamara(800, 600, 99)));
  const p5 = verifica('5 × 201 y la sexta → 422', cinco.every((r) => r.s === 201) && sexta.s === 422, `${cinco.map((r) => r.s).join(',')} → ${sexta.s} ${JSON.stringify(sexta.d?.message)}`);
  casilla(5, 'La sexta foto visible de un evento se rechaza con 422', p5);

  // ── 6 ──
  log('\n## 6. Foto a un evento de otro usuario');
  const ajeno = await subir(OTRO, { uuid: uuid(), afectacion_evento_id: ev1 }, app1);
  const p6 = verifica('estudiante1 sube a un evento de estudiante9 → 403', ajeno.s === 403, `${ajeno.s} ${JSON.stringify(ajeno.d?.message)}`);
  casilla(6, 'Subir foto a un evento de otro usuario responde 403', p6);

  // ── 7 ──
  log('\n## 7. Archivo de texto renombrado a .jpg');
  const texto = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1 }, Buffer.from('esto es texto aunque se llame foto.jpg\n'.repeat(50)));
  const p7 = verifica('→ 415 (revisa el contenido, no la extensión)', texto.s === 415, `${texto.s} ${JSON.stringify(texto.d?.message)}`);
  casilla(7, 'Un archivo de texto renombrado a .jpg responde 415', p7);

  // ── 8 ──
  log('\n## 8. Archivo de más de 5 MB');
  const enorme = Buffer.concat([camara.subarray(0, 4), require('crypto').randomBytes(5 * 1024 * 1024 + 4096)]);
  const g8 = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1 }, enorme);
  const p8 = verifica(`${(enorme.length / 1048576).toFixed(2)} MB → 413`, g8.s === 413, `${g8.s} ${JSON.stringify(g8.d?.message)}`);
  casilla(8, 'Un archivo de más de 5 MB responde 413', p8);

  // ── 9 ──
  log('\n## 9. Evento ANULADO');
  const d9 = await detectar();
  const ev9 = d9.d?.evento?.id;
  const antesAn = contar(await subir(EST, { uuid: uuid(), afectacion_evento_id: ev9 }, app1.subarray(0)));
  const an = await api('PATCH', `/fitosanitario/eventos/${ev9}/estado`, DOC, { estado: 'ANULADO', motivo: 'Prueba de aceptación de fotos (ERP real)' });
  const f9 = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev9 }, await comprimirComoLaApp(await fotoCamara(800, 600, 9)));
  const l9 = await erpGet(`/evidencias?afectacion_evento_id=${ev9}`, EST);
  const p9 = verifica('El docente anula en Sanidad (200) y la foto nueva → 409; la anterior queda como historial', an.s === 200 && f9.s === 409 && antesAn.s === 201 && l9.d?.length === 1, `${an.s} ${f9.s} ${JSON.stringify(f9.d?.message)} lista=${l9.d?.length}`);
  casilla(9, 'Subir foto a un evento ANULADO responde 409', p9);

  // ── 10 ──
  log('\n## 10. Errores de programación → 400');
  const sinUuid = await subir(EST, { afectacion_evento_id: ev1 }, app1);
  const dos = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1, tarea_id: 39 }, app1);
  const ninguno = await subir(EST, { uuid: uuid() }, app1);
  const fecha = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1, tomada_en: '23/11/2026 08:14' }, app1);
  const p10 = verifica('Sin uuid / tarea_id + afectacion_evento_id / sin destino / fecha mal escrita → 400', [sinUuid, dos, ninguno, fecha].every((r) => r.s === 400), [sinUuid, dos, ninguno, fecha].map((r) => r.s).join(','));
  casilla(10, 'Subir sin uuid, o con tarea_id y afectacion_evento_id a la vez, responde 400', p10);

  // ── 11 ──
  log('\n## 11. Sin GPS en el EXIF de la foto descargada');
  const conGps = await sharp(await fotoCamara(1600, 1200, 21)).withExif({ IFD0: { Make: 'Camara de prueba' },
    IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '0/1 7/1 2400/100', GPSLongitudeRef: 'W', GPSLongitude: '79/1 27/1 3600/100' } }).jpeg({ quality: 85 }).toBuffer();
  const mIn = await medidas(conGps);
  verifica('La foto de entrada SÍ trae EXIF con GPS (si no, la prueba no probaría nada)', tieneGps(mIn.exif), `exif=${mIn.exif?.length}`);
  const f11 = contar(await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1, tomada_en: tomada() }, conGps));
  const baj = f11.s === 201 ? await erpGet(`/evidencias/${f11.d.id}/archivo`, EST) : { s: f11.s };
  const mOut = baj.s === 200 ? await medidas(baj.buf) : {};
  const p11 = verifica('Descargada del ERP: sin EXIF y sin GPS', f11.s === 201 && baj.s === 200 && !mOut.exif && !tieneGps(mOut.exif), `${f11.s} ${baj.s} exif=${mOut.exif?.length}`);
  casilla(11, 'La foto descargada del ERP no trae ubicación GPS en su EXIF', p11);

  // ── 12 ──
  log('\n## 12. La foto de una DETECCION en el historial de la planta del ERP');
  const [{ planta_id: planta1 }] = await q('SELECT planta_id FROM fito_afectaciones WHERE id = $1', [ev1]);
  const afs = await erpGet('/afectaciones?lote_id=1', DOC);
  const af = afs.d?.afectaciones?.find((a) => a.id === ev1);
  const p12a = verifica('API: GET /agronomia/afectaciones trae la detección con su foto en «fotos»', afs.s === 200 && af && af.planta_id === planta1 && (af.fotos || []).some((f) => f.id === f1.d?.id), `${afs.s} ${af ? (af.fotos || []).length : 'sin afectación'}`);
  const pantalla = fs.readFileSync('C:/Users/Ander/Documents/_comparacion/frontend-agronomia/components/afectaciones.tsx', 'utf8');
  // Esto solo lee el código. Que la foto se VE en la pantalla se comprueba aparte abriendo frontend-agronomia en un
  // navegador (28/11: capturas en docs/aceptacion/); este script no puede mirar la pantalla.
  const p12b = verifica('Código: frontend-agronomia (components/afectaciones.tsx) dibuja a.fotos y e.fotos', /<FotosEvento fotos=\{a\.fotos\}/.test(pantalla) && /<FotosEvento fotos=\{e\.fotos\}/.test(pantalla),
    'la lista de afectaciones del lote/planta no usa a.fotos ni e.fotos');
  casilla(12, 'La foto de una DETECCION aparece en el historial de la planta del ERP', p12a && p12b,
    p12a && !p12b ? 'la API la entrega, pero la pantalla del ERP no la muestra: es de Jenner' : 'API y código; la pantalla se mira aparte en el navegador');

  // ── Más reglas del contrato ──
  log('\n## Más reglas del contrato (no son casillas)');
  // GET /tareas/56 y no mis-tareas: mis-tareas solo trae labores abiertas y la de aceptación de labores la finaliza.
  const tarea56 = (await erpGet('/tareas/56', EST)).d;
  verifica('GET /tareas/56: la labor de Sanidad (Tratamiento Fitosanitario) trae fotos_minimas = 1 del tipo', tarea56?.fotos_minimas === 1, `llega ${tarea56?.fotos_minimas}`);
  const tipos = (await erpGet('/tipos-tarea', EST)).d;
  verifica('GET /tipos-tarea agrega fotos_minimas a cada tipo', Array.isArray(tipos) && tipos.every((t) => 'fotos_minimas' in t), 'no trae el campo');
  const uEv = uuid();
  const dU = await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: plantas[pi++ % plantas.length], catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora(), uuid: uEv, id_cliente: uEv });
  const porUuid = contar(await subir(EST, { uuid: uuid(), afectacion_evento_uuid: uEv }, app1));
  verifica('Con la columna uuid en fito_afectaciones, el ERP acepta afectacion_evento_uuid', dU.s === 201 && porUuid.s === 201, `${dU.s} → ${porUuid.s} ${JSON.stringify(porUuid.d?.message)}`);
  const fb = contar(await subir(EST, { uuid: uuid(), afectacion_evento_id: ev4 }, await comprimirComoLaApp(await fotoCamara(800, 600, 31))));
  const borraAjeno = await fetch(`${ERP}/evidencias/${fb.d?.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${OTRO}` } });
  const borra = await fetch(`${ERP}/evidencias/${fb.d?.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${EST}` } });
  if (borra.status === 204) borradas++;
  verifica('DELETE de una foto propia con el evento REGISTRADO → 204; de otro usuario → 403', borra.status === 204 && borraAjeno.status === 403, `${borra.status} ${borraAjeno.status}`);
  const val = await api('PATCH', `/fitosanitario/eventos/${ev4}/estado`, DOC, { estado: 'VALIDADO' });
  const borraVal = await fetch(`${ERP}/evidencias/${a4.d?.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${EST}` } });
  verifica('Con el evento VALIDADO, borrar → 409', val.s === 200 && borraVal.status === 409, `${val.s} ${borraVal.status}`);
  const vOtro = await erpGet(`/evidencias?afectacion_evento_id=${ev1}`, OTRO);
  const vDoc = await erpGet(`/evidencias?afectacion_evento_id=${ev1}`, DOC);
  verifica('Ver: otro estudiante con FITO_REGISTRAR y el docente → 200', vOtro.s === 200 && vDoc.s === 200, `${vOtro.s} ${vDoc.s}`);
  const malToken = await subir('token-vencido', { uuid: uuid(), afectacion_evento_id: ev1 }, app1);
  verifica('Token vencido o inválido → 401 (la app renueva con el refresh y reintenta una vez)', malToken.s === 401, `${malToken.s}`);
  const fotosDespues = +(await q('SELECT count(*) c FROM evidencias_foto'))[0].c;
  verifica('evidencias_foto solo cambió por la API del ERP (filas nuevas = 201 recibidos − borradas)', fotosDespues - fotosAntes === creadas - borradas, `${fotosAntes} → ${fotosDespues}, 201=${creadas}, borradas=${borradas}`);

  // 429 al final: después el ERP limita a este equipo durante un minuto.
  log('\n## 429 (al final: deja al equipo limitado un minuto)');
  let primero429 = 0;
  for (let i = 1; i <= 260 && !primero429; i++) { const r = await fetch(`${ERP}/evidencias?afectacion_evento_id=${ev1}`, { headers: { authorization: `Bearer ${EST}` } }); if (r.status === 429) primero429 = i; }
  verifica('Ráfaga de peticiones → 429 (la app espera y reintenta)', primero429 > 0, `sin 429 en 260 peticiones`);
  if (primero429) log(`  (el primer 429 llegó en la petición ${primero429})`);

  log('\n## Las 12 casillas');
  for (const c of casillas) log(`${c.paso ? '☑' : '☒'} ${String(c.n).padStart(2)}. ${c.texto}${c.nota ? `  _(${c.nota})_` : ''}`);
  log(`\nResultado: ${ok} correctas, ${fallos} fallidas · casillas ${casillas.filter((c) => c.paso).length}/12`);
  if (salida) fs.writeFileSync(salida, lineas.join('\n') + '\n');
  await db.end();
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
