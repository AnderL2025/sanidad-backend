/* eslint-disable */
/**
 * Prueba de aceptación del compañero (CLAUDE.md › «Contrato con el ERP») contra el ERP REAL, con las mismas llamadas
 * HTTP que hace la app: login estudiante9 → mis-tareas muestra el tratamiento → TRATAMIENTO en Sanidad, gasto de insumo
 * y FINALIZADA en el ERP → la planta F03C04 de T001-L1 queda «En seguimiento» y el stock baja → SEGUIMIENTO CONTROLADA la
 * deja «Resuelta» → un SEGUIMIENTO sin resultado es rechazado.
 * Ronda «ERP real», Fase 4 (27/11/2026). ESCRIBE en la copia (por las APIs).
 * 28/11: regla del 422 al finalizar sin fotos, e inspección sin hallazgos (foto del lote con tarea_id; el administrador
 * planifica una inspección para estudiante9 en la copia).
 * Uso: DB_PASSWORD=… node scripts/aceptacion-labores-erp.js <base copia>
 */
const fs = require('fs');
const { Client } = require('pg');
const BASE = process.env.BASE || 'http://localhost:3010/api/v1';
const ERP = process.env.ERP || 'http://localhost:3006/agronomia';
const AUTH = process.env.AUTH || 'http://localhost:3001';
const DB_NAME = process.argv[2] || process.env.DB_NAME;
const CLAVE = fs.readFileSync(process.env.CLAVE_PRUEBA_ARCHIVO || 'C:/Users/Ander/Downloads/guanabana_prueba (2)/clave-prueba.txt', 'utf8').trim().split(/\r?\n/).pop().trim();
let ok = 0, fallos = 0;
const verifica = (n, c, d = '') => { c ? ok++ : fallos++; console.log(`  ${c ? '✔' : '✘'} ${n}${!c && d ? ' — ' + d : ''}`); return !!c; };
const login = async (correo) => (await (await fetch(`${AUTH}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ correo, password: CLAVE, cliente: 'movil', dispositivo: 'aceptacion-labores' }) })).json()).access_token;
async function llamar(base, method, ruta, tok, body) {
  const r = await fetch(base + ruta, { method, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}

(async () => {
  if (!/tmp/.test(DB_NAME || '')) { console.error('Solo contra una copia desechable (nombre con «tmp»).'); process.exit(2); }
  const db = new Client({ host: process.env.DB_HOST || 'localhost', user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: DB_NAME });
  await db.connect();
  const estado = async (id) => (await db.query('SELECT estado_afectacion FROM v_fito_afectaciones_estado WHERE afectacion_id = $1', [id])).rows[0]?.estado_afectacion;
  const EST = await login('estudiante9@demo.guanabana.test');
  console.log('# Labor de tratamiento de punta a punta contra el ERP real');

  const mis = await llamar(ERP, 'GET', '/mis-tareas', EST);
  const t56 = Array.isArray(mis.d) ? mis.d.find((t) => t.id === 56) : null;
  verifica('mis-tareas (ERP real) muestra la labor 56 «Tratamiento Fitosanitario» de SANIDAD con la planta F03C04', mis.s === 200 && t56?.app_registro === 'SANIDAD' && t56.plantas?.some((p) => /F03C04/.test(p.codigo_planta)), `${mis.s} ${JSON.stringify(t56)?.slice(0, 200)}`);
  const planificado = t56?.insumos?.[0];
  const insumoId = planificado?.insumo_id ?? planificado?.id;
  verifica('La labor trae su insumo planificado', !!insumoId, JSON.stringify(t56?.insumos));
  const ins = await llamar(ERP, 'GET', '/insumos', EST);
  verifica('GET /agronomia/insumos con AGRO_CONSULTAR → 200', ins.s === 200, `${ins.s}`);
  const stockAntes = Number((Array.isArray(ins.d) ? ins.d : ins.d?.data ?? []).find((i) => i.id === insumoId)?.stock_actual);
  const plantas = await llamar(ERP, 'GET', `/lotes/${t56?.lote_id}/plantas`, EST);
  verifica('GET /agronomia/lotes/:id/plantas (lote de la labor) → 200', plantas.s === 200 && (Array.isArray(plantas.d) ? plantas.d : plantas.d?.plantas ?? []).length > 0, `${plantas.s}`);

  const afect = 4; // perforador del fruto, planta 16 (F03C04), detectado en la inspección 39
  console.log(`  estado inicial de la afectación ${afect}: ${await estado(afect)}`);
  const u = crypto.randomUUID();
  const tr = await llamar(BASE, 'POST', `/fitosanitario/afectaciones/${afect}/tratamientos`, EST, { tarea_id: 56, insumo_id: insumoId, dosis: 2, dosis_unidad: 'mL/L', fecha: new Date().toISOString(), uuid: u, id_cliente: u });
  verifica('TRATAMIENTO en Sanidad con afectacion_id, tarea_id, insumo_id, dosis y unidad → 201', tr.s === 201 && tr.d?.evento?.id, `${tr.s} ${JSON.stringify(tr.d)?.slice(0, 200)}`);
  const gasto = await llamar(ERP, 'POST', '/tareas/56/insumos', EST, { insumo_id: insumoId, cantidad_usada: 0.1 });
  verifica('Gasto de insumo POST /agronomia/tareas/56/insumos {insumo_id, cantidad_usada} → 2xx', gasto.s >= 200 && gasto.s < 300, `${gasto.s} ${JSON.stringify(gasto.d)}`);
  // 28/11 (ERP cadbc2f): una labor de Sanidad no se finaliza sin las fotos mínimas de su tipo (Tratamiento = 1).
  verifica('mis-tareas trae fotos_minimas 1 y fotos_faltantes 1 en la labor 56', t56?.fotos_minimas === 1 && t56?.fotos_faltantes === 1, JSON.stringify({ m: t56?.fotos_minimas, f: t56?.fotos_faltantes }));
  const sinFoto = await llamar(ERP, 'PATCH', '/tareas/56/estado', EST, { estado: 'FINALIZADA', fecha_finalizacion: new Date().toISOString() });
  verifica('FINALIZADA sin la foto del tratamiento → 422 {tarea_id, tiene: 0, minimo: 1} (la app lo trata: DEF-18)', sinFoto.s === 422 && sinFoto.d?.tarea_id === 56 && sinFoto.d?.tiene === 0 && sinFoto.d?.minimo === 1, `${sinFoto.s} ${JSON.stringify(sinFoto.d)}`);
  const sharp = require(process.env.SHARP || 'C:/Users/Ander/Documents/_comparacion/backend-agronomia/node_modules/sharp');
  const jpg = await sharp({ create: { width: 1200, height: 900, channels: 3, background: { r: 70, g: 120, b: 40 } } }).jpeg({ quality: 80 }).toBuffer();
  const fd = new FormData();
  fd.append('uuid', crypto.randomUUID()); fd.append('afectacion_evento_id', String(tr.d?.evento?.id));
  fd.append('archivo', new Blob([jpg], { type: 'image/jpeg' }), 'foto.jpg');
  const foto = await fetch(`${ERP}/evidencias`, { method: 'POST', headers: { authorization: `Bearer ${EST}` }, body: fd });
  verifica('Foto del TRATAMIENTO (afectacion_evento_id = id del evento) → 201', foto.status === 201, `${foto.status}`);
  const t56b = await llamar(ERP, 'GET', '/tareas/56', EST);
  verifica('GET /tareas/56: fotos_visibles 1 y fotos_faltantes 0', t56b.d?.fotos_visibles === 1 && t56b.d?.fotos_faltantes === 0, JSON.stringify({ v: t56b.d?.fotos_visibles, f: t56b.d?.fotos_faltantes }));
  const fin = await llamar(ERP, 'PATCH', '/tareas/56/estado', EST, { estado: 'FINALIZADA', fecha_finalizacion: new Date().toISOString() });
  verifica('PATCH /agronomia/tareas/56/estado FINALIZADA con la foto → 200', fin.s === 200, `${fin.s} ${JSON.stringify(fin.d)}`);
  verifica('La afectación queda «EN_SEGUIMIENTO» en la vista que lee el ERP', (await estado(afect)) === 'EN_SEGUIMIENTO', await estado(afect));
  const ins2 = await llamar(ERP, 'GET', '/insumos', EST);
  const stockDespues = Number((Array.isArray(ins2.d) ? ins2.d : ins2.d?.data ?? []).find((i) => i.id === insumoId)?.stock_actual);
  verifica(`El stock baja (${stockAntes} → ${stockDespues})`, stockDespues < stockAntes, `${stockAntes} → ${stockDespues}`);
  const enErp = await llamar(ERP, 'GET', `/afectaciones?lote_id=${t56?.lote_id}`, EST);
  const a4 = enErp.d?.afectaciones?.find((a) => a.id === afect);
  verifica('En el ERP la planta F03C04 sale «En seguimiento»', /SEGUIMIENTO/.test(a4?.estado || ''), `${a4?.estado} ${JSON.stringify(Object.keys(a4 || {}))}`);
  console.log(`  campos del ERP para la afectación: ${JSON.stringify({ estado: a4?.estado, tratamientos: a4?.tratamientos, proxima: a4?.proxima_reinspeccion ?? a4?.reinspeccion ?? null })}`);

  const sinRes = await llamar(BASE, 'POST', `/fitosanitario/afectaciones/${afect}/seguimientos`, EST, { fecha: new Date().toISOString(), uuid: crypto.randomUUID() });
  verifica('SEGUIMIENTO sin resultado → rechazado (400)', sinRes.s === 400, `${sinRes.s}`);
  const u2 = crypto.randomUUID();
  const sg = await llamar(BASE, 'POST', `/fitosanitario/afectaciones/${afect}/seguimientos`, EST, { tarea_id: 39, resultado: 'CONTROLADA', fecha: new Date().toISOString(), uuid: u2, id_cliente: u2 });
  verifica('SEGUIMIENTO CONTROLADA → 201', sg.s === 201, `${sg.s} ${JSON.stringify(sg.d)?.slice(0, 200)}`);
  verifica('… y la deja «RESUELTA»', (await estado(afect)) === 'RESUELTA', await estado(afect));
  const enErp2 = await llamar(ERP, 'GET', `/afectaciones?lote_id=${t56?.lote_id}`, EST);
  verifica('En el ERP sale «Resuelta»', /RESUELTA/.test(enErp2.d?.afectaciones?.find((a) => a.id === afect)?.estado || ''), enErp2.d?.afectaciones?.find((a) => a.id === afect)?.estado);
  // ── Inspección sin hallazgos (contrato de fotos actualizado el 28/11, respuesta de Jenner a J5) ──
  // Lo mismo que reprodujo Jenner: inspección sin eventos → pide 1 foto → finalizar 422 → foto del lote con tarea_id
  // (sin afectacion_evento_id) → 201 → finalizar 200. La labor la crea un administrador por la API del ERP (en la copia).
  console.log('\n# Inspección sin hallazgos: foto del lote con tarea_id');
  const ADMIN = await login('admin@demo.guanabana.test');
  const OTRO = await login('estudiante1@demo.guanabana.test');
  const me = await llamar(AUTH, 'GET', '/auth/me', EST);
  const yo = me.d?.id ?? me.d?.usuario?.id;
  const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
  const plan = await llamar(ERP, 'POST', '/planificaciones', ADMIN, { titulo: 'Aceptación: inspección sin hallazgos', tipo_tarea_id: 97, lote_id: 1, fecha: hoy, estudiantes: [yo] });
  verifica('El administrador planifica una «Inspeccion Fitosanitaria» del lote 1 para estudiante9 → 2xx', plan.s >= 200 && plan.s < 300, `${plan.s} ${JSON.stringify(plan.d)?.slice(0, 200)}`);
  const mis2 = await llamar(ERP, 'GET', '/mis-tareas', EST);
  const insp = (Array.isArray(mis2.d) ? mis2.d : []).filter((t) => t.tipo_tarea_id === 97 && t.lote_id === 1 && t.estado !== 'FINALIZADA').sort((a, b) => b.id - a.id)[0];
  verifica('1. Inspección sin eventos en mis-tareas: fotos_minimas 1 y fotos_faltantes 1', insp && insp.fotos_minimas === 1 && insp.fotos_faltantes === 1, JSON.stringify(insp && { id: insp.id, m: insp.fotos_minimas, f: insp.fotos_faltantes }));
  const tid = insp?.id;
  const fin1 = await llamar(ERP, 'PATCH', `/tareas/${tid}/estado`, EST, { estado: 'FINALIZADA', fecha_finalizacion: new Date().toISOString() });
  verifica('2. Finalizar sin foto → 422 {tiene: 0, minimo: 1}', fin1.s === 422 && fin1.d?.tiene === 0 && fin1.d?.minimo === 1, `${fin1.s} ${JSON.stringify(fin1.d)}`);
  const subirA = async (tok, campos) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(campos)) f.append(k, String(v));
    f.append('archivo', new Blob([jpg], { type: 'image/jpeg' }), 'lote.jpg');
    const r = await fetch(`${ERP}/evidencias`, { method: 'POST', headers: { authorization: `Bearer ${tok}` }, body: f });
    let d = null; try { d = await r.json(); } catch {}
    return { s: r.status, d };
  };
  const ambos = await subirA(EST, { uuid: crypto.randomUUID(), tarea_id: tid, afectacion_evento_id: tr.d?.evento?.id });
  verifica('No pasa: tarea_id y afectacion_evento_id juntos → 400', ambos.s === 400, `${ambos.s} ${JSON.stringify(ambos.d?.message)}`);
  const ajena = await subirA(OTRO, { uuid: crypto.randomUUID(), tarea_id: tid });
  verifica('No pasa: foto del lote con el token de otro estudiante → 403', ajena.s === 403, `${ajena.s} ${JSON.stringify(ajena.d?.message)}`);
  const lote1 = await subirA(EST, { uuid: crypto.randomUUID(), tarea_id: tid, tomada_en: new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 19) + '-05:00' });
  verifica('3. Foto del lote con tarea_id (sin afectacion_evento_id) → 201', lote1.s === 201 && lote1.d?.tarea_id === tid && !lote1.d?.afectacion_evento_id, `${lote1.s} ${JSON.stringify(lote1.d)?.slice(0, 200)}`);
  const t2 = await llamar(ERP, 'GET', `/tareas/${tid}`, EST);
  verifica('   GET /tareas/:id: fotos_visibles 1 y fotos_faltantes 0', t2.d?.fotos_visibles === 1 && t2.d?.fotos_faltantes === 0, JSON.stringify({ v: t2.d?.fotos_visibles, f: t2.d?.fotos_faltantes }));
  const mas = [];
  for (let i = 0; i < 4; i++) mas.push((await subirA(EST, { uuid: crypto.randomUUID(), tarea_id: tid })).s);
  const sexta = await subirA(EST, { uuid: crypto.randomUUID(), tarea_id: tid });
  verifica('No pasa: la sexta foto de la misma tarea → 422 (máximo 5 por tarea)', mas.every((c) => c === 201) && sexta.s === 422, `${mas.join(',')} → ${sexta.s} ${JSON.stringify(sexta.d?.message)}`);
  const fin2 = await llamar(ERP, 'PATCH', `/tareas/${tid}/estado`, EST, { estado: 'FINALIZADA', fecha_finalizacion: new Date().toISOString() });
  const t3 = await llamar(ERP, 'GET', `/tareas/${tid}`, EST);
  verifica('4. Finalizar con la foto del lote → 200 y la tarea queda FINALIZADA', fin2.s === 200 && t3.d?.estado === 'FINALIZADA', `${fin2.s} ${t3.d?.estado}`);
  const enSanidad = await db.query('SELECT count(*)::int AS n FROM fito_afectaciones WHERE tarea_id = $1', [tid]);
  verifica('La inspección terminó sin ningún evento en fito_afectaciones (todas las plantas sanas)', enSanidad.rows[0].n === 0, `${enSanidad.rows[0].n}`);

  let otra = null;
  try { await db.query('BEGIN'); await db.query(`INSERT INTO fito_afectaciones (tipo_evento, afectacion_id, planta_id, lote_id, resultado, registrado_por) VALUES ('SEGUIMIENTO', $1, 9, 1, 'MEJORO', 12)`, [afect]); } catch (e) { otra = e; } finally { await db.query('ROLLBACK'); }
  verifica('Un SEGUIMIENTO de otra planta lo rechaza la base (chk_fito_misma_planta)', otra?.constraint === 'chk_fito_misma_planta', otra?.message);

  console.log(`\nResultado: ${ok} correctas, ${fallos} fallidas`);
  await db.end();
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
