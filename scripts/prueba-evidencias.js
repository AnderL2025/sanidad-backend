/**
 * Fotos de evidencia (v13) de punta a punta: backend de Sanidad (guarda el evento) + ERP (recibe la foto).
 * Mientras backend-agronomia no esté en esta PC, el ERP es scripts/erp-simulado.js: esta suite prueba el contrato de
 * García tal como lo imita el simulador y, sobre todo, que el backend devuelva lo que la app necesita (el id del evento).
 * Mismo entorno que la suite de contrato (copia desechable + login y ERP simulados). ESCRIBE en la BD de prueba (eventos).
 * Uso:  DB_PASSWORD=... DB_NAME=<copia> node scripts/prueba-evidencias.js [--salida archivo.md]
 */
const { Client } = require('pg');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://localhost:3007/api/v1';
const ERP = process.env.ERP || 'http://localhost:3106/agronomia';
const salida = process.argv.includes('--salida') ? process.argv[process.argv.indexOf('--salida') + 1] : null;
const EST = 'u12', OTRO = 'u4', ALIM = 'u14', DOC = 'u3';
const lineas = [];
const log = (s) => { console.log(s); lineas.push(s); };
let ok = 0, fallos = 0;
function verifica(nombre, cond, detalle = '') { if (cond) { ok++; log(`  ✔ ${nombre}`); } else { fallos++; log(`  ✘ ${nombre} ${detalle}`); } }

async function api(method, ruta, tok, body) {
  const r = await fetch(BASE + ruta, { method, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}

/** JPEG mínimo con sus medidas; con gps = true lleva un bloque EXIF (APP1) con datos de ubicación falsos. */
function jpeg(ancho, alto, { relleno = 2000, gps = false } = {}) {
  const seg = (m, datos) => Buffer.concat([Buffer.from([0xff, m, (datos.length + 2) >> 8, (datos.length + 2) & 255]), datos]);
  const partes = [Buffer.from([0xff, 0xd8])];
  if (gps) partes.push(seg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), Buffer.from('MM\0*GPSLatitudeRef N GPSLatitude -0.123456 GPSLongitude -79.456789', 'latin1')])));
  partes.push(seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')));
  partes.push(seg(0xc0, Buffer.from([8, alto >> 8, alto & 255, ancho >> 8, ancho & 255, 1, 1, 0x11, 0])));
  partes.push(seg(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0])), Buffer.alloc(relleno, 0x55), Buffer.from([0xff, 0xd9]));
  return Buffer.concat(partes);
}

async function subir(tok, campos, archivo = jpeg(1600, 1200), base = ERP) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) if (v !== undefined) fd.append(k, String(v));
  if (archivo) fd.append('archivo', new Blob([archivo], { type: 'image/jpeg' }), 'foto.jpg');
  const r = await fetch(`${base}/evidencias`, { method: 'POST', headers: tok ? { authorization: `Bearer ${tok}` } : {}, body: fd });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}
const lista = async (tok, evento, base = ERP) => {
  const r = await fetch(`${base}/evidencias?afectacion_evento_id=${evento}`, { headers: { authorization: `Bearer ${tok}` } });
  return { s: r.status, d: await r.json().catch(() => null) };
};
const uuid = () => crypto.randomUUID();
const ahora = () => new Date().toISOString();
const tomada = '2026-11-23T08:14:05-05:00';

(async () => {
  const db = new Client({ host: process.env.DB_HOST || 'localhost', user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  await db.connect();
  if (!/tmp|cierre/.test(process.env.DB_NAME || '')) { console.error('Solo contra una copia desechable'); process.exit(2); }
  const q = async (s, p) => (await db.query(s, p)).rows;
  const [{ id: ant }] = await q("select id from fito_catalogo where codigo='ANTRACNOSIS'");
  const plantas = (await q('select id from plantas where lote_id = 1 order by id desc limit 20')).map((x) => x.id);
  let pi = 0;
  const detectar = (tok = EST, extra = {}) => { const u = uuid(); return api('POST', '/fitosanitario/afectaciones', tok, { planta_id: plantas[pi++ % plantas.length], catalogo_id: ant, severidad: 'LEVE', fecha: ahora(), id_cliente: u, uuid: u, ...extra }); };
  const antesBase = +(await q('select count(*) c from evidencias_foto'))[0].c;

  log('\n## 1. Subir y ver (orden: primero el evento, después la foto)');
  const d1 = await detectar();
  const ev1 = d1.d?.evento?.id;
  verifica('El backend devuelve el id del evento (DETECCION)', d1.s === 201 && ev1 === d1.d.id, JSON.stringify(d1.d?.evento));
  const f1u = uuid();
  const f1 = await subir(EST, { uuid: f1u, afectacion_evento_id: ev1, tomada_en: tomada });
  verifica('POST /evidencias con afectacion_evento_id → 201 con la ficha', f1.s === 201 && f1.d?.afectacion_evento_id === ev1 && f1.d?.uuid === f1u && /\/evidencias\/\d+\/archivo$/.test(f1.d?.url) && /tam=miniatura/.test(f1.d?.url_miniatura), `${f1.s} ${JSON.stringify(f1.d)}`);
  verifica('… pesa menos de 600 KB y mide 1600 px o menos', f1.d?.tamano_bytes < 600 * 1024 && Math.max(f1.d?.ancho, f1.d?.alto) <= 1600, JSON.stringify(f1.d));
  verifica('… tomada_en guardada (ISO con zona)', f1.d?.tomada_en === new Date(tomada).toISOString(), f1.d?.tomada_en);
  const l1 = await lista(EST, ev1);
  verifica('GET /evidencias?afectacion_evento_id → la foto aparece', l1.s === 200 && l1.d?.length === 1 && l1.d[0].id === f1.d?.id);
  const img = await fetch(`${ERP}/evidencias/${f1.d?.id}/archivo`, { headers: { authorization: `Bearer ${EST}` } });
  const mini = await fetch(`${ERP}/evidencias/${f1.d?.id}/archivo?tam=miniatura`, { headers: { authorization: `Bearer ${EST}` } });
  verifica('La foto grande y la miniatura se descargan con el header Authorization (image/jpeg)', img.status === 200 && mini.status === 200 && /image\/jpeg/.test(img.headers.get('content-type')));
  const sinTok = await fetch(`${ERP}/evidencias/${f1.d?.id}/archivo`);
  verifica('Sin token → 401 (no hay URL pública)', sinTok.status === 401);

  log('\n## 2. Reintentos');
  const rep = await subir(EST, { uuid: f1u, afectacion_evento_id: ev1, tomada_en: tomada });
  verifica('El mismo uuid con el mismo archivo → 200 y una sola foto', rep.s === 200 && rep.d?.id === f1.d?.id && (await lista(EST, ev1)).d.length === 1, `${rep.s}`);
  const otroArchivo = await subir(EST, { uuid: f1u, afectacion_evento_id: ev1 }, jpeg(1600, 1200, { relleno: 999 }));
  verifica('El mismo uuid con OTRO archivo → 409', otroArchivo.s === 409, `${otroArchivo.s}`);
  const noExiste = await subir(EST, { uuid: uuid(), afectacion_evento_id: 2147480000 });
  verifica('Evento que aún no existe (sin sincronizar) → 404', noExiste.s === 404, `${noExiste.s}`);
  const uEv = uuid();
  const antes = await subir(EST, { uuid: uuid(), afectacion_evento_uuid: uEv });
  const dU = await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: plantas[pi++ % plantas.length], catalogo_id: ant, severidad: 'LEVE', fecha: ahora(), uuid: uEv });
  const despues = await subir(EST, { uuid: uuid(), afectacion_evento_uuid: uEv });
  verifica('Con afectacion_evento_uuid (columna uuid de la Fase 3): 404 antes del evento, 201 después', antes.s === 404 && dU.s === 201 && despues.s === 201 && despues.d?.afectacion_evento_id === dU.d.id, `${antes.s} ${dU.s} ${despues.s}`);

  log('\n## 3. Rechazos que no se reintentan');
  const ajeno = await subir(OTRO, { uuid: uuid(), afectacion_evento_id: ev1 });
  verifica('Foto a un evento de otro usuario → 403', ajeno.s === 403, `${ajeno.s}`);
  const texto = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1 }, Buffer.from('esto es texto aunque se llame foto.jpg'));
  verifica('Archivo de texto renombrado a .jpg → 415', texto.s === 415, `${texto.s}`);
  const grande = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1 }, jpeg(1600, 1200, { relleno: 5 * 1024 * 1024 + 10 }));
  verifica('Más de 5 MB → 413', grande.s === 413, `${grande.s}`);
  const sinUuid = await subir(EST, { afectacion_evento_id: ev1 });
  const dosDestinos = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1, tarea_id: 39 });
  const ninguno = await subir(EST, { uuid: uuid() });
  const malaFecha = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1, tomada_en: '23/11/2026 08:14' });
  verifica('Sin uuid, con dos destinos, sin destino o con fecha mal escrita → 400', [sinUuid, dosDestinos, ninguno, malaFecha].every((r) => r.s === 400), [sinUuid, dosDestinos, ninguno, malaFecha].map((r) => r.s).join(','));
  const sinSesion = await subir(null, { uuid: uuid(), afectacion_evento_id: ev1 });
  verifica('Sin sesión → 401', sinSesion.s === 401);

  log('\n## 4. Máximo de 5 fotos visibles por evento');
  const d5 = await detectar();
  const ev5 = d5.d.evento.id;
  const cinco = [];
  for (let i = 0; i < 5; i++) cinco.push(await subir(EST, { uuid: uuid(), afectacion_evento_id: ev5 }, jpeg(1600, 1200, { relleno: 100 + i })));
  const sexta = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev5 }, jpeg(1600, 1200, { relleno: 900 }));
  verifica('Las 5 primeras → 201 y la sexta → 422', cinco.every((r) => r.s === 201) && sexta.s === 422, `${cinco.map((r) => r.s)} ${sexta.s}`);
  const oc = await fetch(`${ERP}/evidencias/${cinco[0].d.id}/ocultar`, { method: 'PATCH', headers: { authorization: `Bearer ${DOC}`, 'content-type': 'application/json' }, body: JSON.stringify({ oculta: true, motivo: 'Foto borrosa' }) });
  const tras = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev5 }, jpeg(1600, 1200, { relleno: 901 }));
  verifica('El docente oculta una (con motivo) y entonces sí entra otra: la oculta no cuenta', oc.status === 200 && tras.s === 201, `${oc.status} ${tras.s}`);
  const l5 = (await lista(EST, ev5)).d;
  verifica('La oculta se lista como tal, con su motivo', l5.some((f) => f.oculta && f.motivo_ocultar === 'Foto borrosa'));
  const ocEst = await fetch(`${ERP}/evidencias/${cinco[1].d.id}/ocultar`, { method: 'PATCH', headers: { authorization: `Bearer ${EST}`, 'content-type': 'application/json' }, body: JSON.stringify({ oculta: true, motivo: 'x' }) });
  verifica('Un estudiante no puede ocultar fotos → 403', ocEst.status === 403);

  log('\n## 5. Borrar y eventos validados o anulados');
  const dB = await detectar();
  const fb = await subir(EST, { uuid: uuid(), afectacion_evento_id: dB.d.evento.id });
  const ajenoBorra = await fetch(`${ERP}/evidencias/${fb.d.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${OTRO}` } });
  const borra = await fetch(`${ERP}/evidencias/${fb.d.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${EST}` } });
  verifica('Borrar una foto propia con el evento REGISTRADO → 204; otro usuario → 403', borra.status === 204 && ajenoBorra.status === 403 && (await lista(EST, dB.d.evento.id)).d.length === 0, `${borra.status} ${ajenoBorra.status}`);
  const fv = await subir(EST, { uuid: uuid(), afectacion_evento_id: dB.d.evento.id });
  const val = await api('PATCH', `/fitosanitario/eventos/${dB.d.evento.id}/estado`, DOC, { estado: 'VALIDADO' });
  const borraVal = await fetch(`${ERP}/evidencias/${fv.d.id}`, { method: 'DELETE', headers: { authorization: `Bearer ${EST}` } });
  verifica('Con el evento VALIDADO, borrar → 409 (ya es historial)', val.s === 200 && borraVal.status === 409, `${val.s} ${borraVal.status}`);
  const dA = await detectar();
  await subir(EST, { uuid: uuid(), afectacion_evento_id: dA.d.evento.id });
  const an = await api('PATCH', `/fitosanitario/eventos/${dA.d.evento.id}/estado`, DOC, { estado: 'ANULADO', motivo: 'prueba de fotos' });
  const fAn = await subir(EST, { uuid: uuid(), afectacion_evento_id: dA.d.evento.id });
  verifica('Evento ANULADO → 409 y las fotos anteriores quedan como historial', an.s === 200 && fAn.s === 409 && (await lista(EST, dA.d.evento.id)).d.length === 1, `${an.s} ${fAn.s}`);

  log('\n## 6. Tratamiento y reinspección: cada evento tiene su id');
  const dT = await detectar();
  const tr = await api('POST', `/fitosanitario/afectaciones/${dT.d.id}/tratamientos`, EST, { tarea_id: 56, insumo_id: 4, dosis: 1, dosis_unidad: 'L', fecha: ahora(), uuid: uuid() });
  const ftr = await subir(EST, { uuid: uuid(), afectacion_evento_id: tr.d?.evento?.id });
  const sg = await api('POST', `/fitosanitario/afectaciones/${dT.d.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'MEJORO', fecha: ahora(), uuid: uuid() });
  const fsg = await subir(EST, { uuid: uuid(), afectacion_evento_id: sg.d?.evento?.id });
  verifica('Foto del TRATAMIENTO y de la REINSPECCIÓN con el id de cada evento (no el de la afectación)', tr.s === 201 && ftr.s === 201 && sg.s === 201 && fsg.s === 201 && ftr.d.afectacion_evento_id !== dT.d.id && fsg.d.afectacion_evento_id !== ftr.d.afectacion_evento_id, `${tr.s} ${ftr.s} ${sg.s} ${fsg.s}`);

  log('\n## 7. Quién ve las fotos');
  const vOtro = await lista(OTRO, ev1);
  const vAlim = await lista(ALIM, ev1);
  const vDoc = await lista(DOC, ev1);
  verifica('Otro estudiante con FITO_REGISTRAR y el docente las ven; Alimentos (solo FITO_CONSULTAR) no', vOtro.d.length === 1 && vDoc.d.length === 1 && vAlim.d.length === 0, `${vOtro.d.length} ${vDoc.d.length} ${vAlim.d.length}`);
  const semilla = await lista(EST, 1);
  verifica('Las fotos de ejemplo de la base (evento 1) se listan', semilla.s === 200 && semilla.d.length >= 1, JSON.stringify(semilla.d).slice(0, 120));

  log('\n## 8. EXIF y GPS');
  const fg = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1 }, jpeg(1600, 1200, { gps: true }));
  const bajada = Buffer.from(await (await fetch(`${ERP}/evidencias/${fg.d.id}/archivo`, { headers: { authorization: `Bearer ${EST}` } })).arrayBuffer());
  verifica('La foto descargada no trae EXIF ni ubicación GPS', fg.s === 201 && !bajada.includes(Buffer.from('Exif')) && !bajada.includes(Buffer.from('GPS')), `${fg.s} ${bajada.length}`);

  log('\n## 9. Sin el ERP o sin la v13');
  const sinErp = await detectar();
  verifica('Un hallazgo sin labor se registra sin pasar por el ERP: las fotos nunca condicionan el evento', sinErp.s === 201 && !!sinErp.d.evento?.id);
  const hijo = spawn(process.execPath, [path.join(__dirname, 'erp-simulado.js')], { env: { ...process.env, PUERTO: '3116', SIM_SIN_V13: '1' }, stdio: 'ignore' });
  let sinV13 = null, listaSin = null;
  for (let i = 0; i < 40; i++) {
    try { sinV13 = await subir(EST, { uuid: uuid(), afectacion_evento_id: ev1 }, jpeg(1600, 1200), 'http://localhost:3116/agronomia'); if (sinV13.s !== 404 || i > 5) break; } catch { await new Promise((r) => setTimeout(r, 250)); }
  }
  listaSin = await lista(EST, ev1, 'http://localhost:3116/agronomia').catch(() => null);
  hijo.kill();
  verifica('Base sin la v13 → la subida responde 503 y la lista llega vacía', sinV13?.s === 503 && Array.isArray(listaSin?.d) && listaSin.d.length === 0, `${sinV13?.s} ${JSON.stringify(listaSin?.d)}`);
  const despuesBase = +(await q('select count(*) c from evidencias_foto'))[0].c;
  verifica('Ninguna prueba escribió en evidencias_foto (las fotos entran solo por la API del ERP)', despuesBase === antesBase, `${antesBase} → ${despuesBase}`);

  log(`\nResultado: ${ok} correctas, ${fallos} fallidas`);
  if (salida) fs.writeFileSync(salida, lineas.join('\n') + '\n');
  await db.end();
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
