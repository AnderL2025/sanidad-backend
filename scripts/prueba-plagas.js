// Sprint 2 (HU02): registro y consulta de afectaciones por PLAGA, y convivencia con las de enfermedad
// (una planta puede tener varias enfermedades y varias plagas a la vez).
// Uso: JWT_SECRET=<.env> DB_URL=postgres://... node scripts/prueba-plagas.js
const jwt = require('jsonwebtoken');
const { Client } = require('pg');
const B = process.env.API || 'http://localhost:3000/api/v1';
const tok = (sub, rol) => jwt.sign({ sub, cedula: '1', correo: 'x@y.z', nombres: 'N', apellidos: 'A', rol }, process.env.JWT_SECRET, { expiresIn: '1h' });
const U2 = tok(2, 'ESTUDIANTE'), U3 = tok(3, 'DOCENTE');
let ok = 0, fail = 0;
const chk = (n, c, x) => { c ? ok++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x).slice(0, 300))); };
const call = async (m, p, t, body) => { const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j; try { j = await r.json(); } catch { j = null; } return { s: r.status, j }; };
const MARCA = 'PRUEBA_PLAGAS';
const PLANTA = 5, LOTE = 4, F = '2026-06-10';
const plaga = (o = {}) => ({ loteId: LOTE, plantaId: PLANTA, plagaId: 'cochinilla-harinosa', fechaDeteccion: F, observacion: MARCA, ...o });
const enf = (o = {}) => ({ loteId: LOTE, plantaId: PLANTA, enfermedadId: 'antracnosis', fechaDeteccion: F, observacion: MARCA, ...o });

(async () => {
  const db = new Client({ connectionString: process.env.DB_URL });
  await db.connect();
  const limpiar = async () => {
    await db.query("delete from registros where tarea_id in (select id from tareas where observacion=$1)", [MARCA]);
    await db.query("delete from tareas where observacion=$1", [MARCA]);
  };
  await limpiar();
  try {
    let r = await call('POST', '/afectaciones/plagas', null, plaga()); chk('sin token -> 401', r.s === 401, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ plagaId: 'no-existe' })); chk('plaga inexistente -> 400', r.s === 400, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ plagaId: 'antracnosis' })); chk('un código de enfermedad no vale como plaga -> 400', r.s === 400, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ plantaId: 99999 })); chk('planta inexistente -> 404', r.s === 404, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ loteId: 1 })); chk('planta de otro lote -> 400', r.s === 400, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ fechaDeteccion: '2099-01-01' })); chk('fecha futura -> 400', r.s === 400, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ fechaDeteccion: '2026-02-30' })); chk('fecha inválida -> 400', r.s === 400, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ observacion: 'a' })); chk('observación muy corta -> 400', r.s === 400, r);
    r = await call('POST', '/afectaciones/plagas', U2, { loteId: LOTE }); chk('faltan campos -> 400', r.s === 400, r);

    r = await call('POST', '/afectaciones/plagas', U2, plaga());
    chk('registrar plaga -> 201 con plagaId y plaga', (r.s === 201 || r.s === 200) && r.j.data.plagaId === 'cochinilla-harinosa' && r.j.data.plaga && !r.j.data.enfermedadId, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga());
    chk('mismo usuario reenvía -> duplicado:true sin crear otra', r.j && r.j.duplicado === true, r);
    r = await call('POST', '/afectaciones/plagas', U3, plaga());
    chk('otro usuario, mismo evento -> 409', r.s === 409, r);

    // Una planta puede tener VARIAS plagas y VARIAS enfermedades a la vez
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ plagaId: 'acaros' })); chk('segunda plaga distinta, misma planta y fecha -> OK', r.s < 300, r);
    r = await call('POST', '/afectaciones/enfermedades', U2, enf()); chk('enfermedad en la misma planta y fecha que una plaga -> OK', r.s < 300, r);
    r = await call('POST', '/afectaciones/enfermedades', U2, enf({ enfermedadId: 'alternariosis' })); chk('segunda enfermedad distinta, misma planta -> OK', r.s < 300, r);
    r = await call('POST', '/afectaciones/plagas', U2, plaga({ fechaDeteccion: '2026-06-20' })); chk('misma plaga en otra fecha (nueva detección) -> OK', r.s < 300, r);

    // Consulta separada por tipo
    r = await call('GET', `/plantas/${PLANTA}/plagas`, U2);
    const pm = (r.j || []).filter((x) => x.observacion === MARCA);
    chk('por planta: 3 plagas (2 cochinilla + 1 ácaros), sin enfermedades', pm.length === 3 && pm.every((x) => x.plagaId), pm);
    chk('por planta: orden de más reciente a más antiguo', pm[0].fechaDeteccion === '2026-06-20', pm.map((x) => x.fechaDeteccion));
    chk('por planta: trae planta, lote, plaga y registrador', pm[0].codigoPlanta && pm[0].nombreLote && pm[0].plaga && pm[0].registradoPor !== undefined, pm[0]);
    r = await call('GET', `/plantas/${PLANTA}/enfermedades`, U2);
    const em = (r.j || []).filter((x) => x.observacion === MARCA);
    chk('enfermedades de la planta: 2 y ninguna plaga mezclada', em.length === 2 && em.every((x) => x.enfermedadId && !x.plagaId), em);
    r = await call('GET', `/lotes/${LOTE}/plagas`, U2);
    chk('por lote: incluye las plagas de la planta', (r.j || []).filter((x) => x.observacion === MARCA).length === 3 && r.j.every((x) => x.loteId === LOTE), r.j && r.j.length);
    r = await call('GET', '/lotes/99999/plagas', U2); chk('lote inexistente -> 404', r.s === 404, r);
    r = await call('GET', '/plantas/99999/plagas', U2); chk('planta inexistente -> 404', r.s === 404, r);
    r = await call('GET', `/plantas/${PLANTA}/plagas`, null); chk('consulta sin token -> 401', r.s === 401, r);

    // Contadores del listado de plantas y de lotes (aditivos: los de enfermedad no cambian)
    r = await call('GET', `/lotes/${LOTE}/plantas`, U2);
    const p = r.j.data.find((x) => x.id === PLANTA);
    chk('listado de plantas: totalPlagas y totalRegistros (enfermedades) separados', p.totalPlagas >= 3 && p.totalRegistros >= 2 && p.ultimaPlaga === '2026-06-20', p);
    r = await call('GET', '/lotes', U2);
    const l = (r.j.data || r.j).find((x) => x.id === LOTE);
    chk('listado de lotes: totalPlagas presente', typeof l.totalPlagas === 'number' && l.totalPlagas >= 3, l);

    // Anulados no se muestran
    await db.query("update registros set estado='ANULADO' where texto_1='acaros' and tarea_id in (select id from tareas where observacion=$1)", [MARCA]);
    r = await call('GET', `/plantas/${PLANTA}/plagas`, U2);
    chk('plaga anulada no aparece', (r.j || []).filter((x) => x.observacion === MARCA).length === 2, r.j && r.j.length);
  } finally {
    await limpiar();
    const left = (await db.query("select count(*)::int c from tareas where observacion=$1", [MARCA])).rows[0].c;
    chk('limpieza: sin filas de prueba', left === 0, left);
    await db.end();
    console.log(`\n${ok} PASS / ${fail} FAIL`);
    process.exit(fail ? 1 : 0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
