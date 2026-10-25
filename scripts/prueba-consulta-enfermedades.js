// Verifica la CONSULTA de afectaciones por enfermedad (Sprint 2, HU01): por planta, por lote,
// orden, campos, anulados, errores y tiempos con volumen. Crea y borra sus propios datos de prueba.
// Uso: JWT_SECRET=<.env> DB_URL=postgres://... node scripts/prueba-consulta-enfermedades.js
const jwt = require('jsonwebtoken');
const { Client } = require('pg');
const B = process.env.API || 'http://localhost:3000/api/v1';
const tok = (sub, rol) => jwt.sign({ sub, cedula: '1', correo: 'x@y.z', nombres: 'N', apellidos: 'A', rol }, process.env.JWT_SECRET, { expiresIn: '1h' });
const T = tok(2, 'ESTUDIANTE');
let ok = 0, fail = 0;
const chk = (n, c, x) => { c ? ok++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x).slice(0, 300))); };
const get = async (p, t = T) => { const t0 = Date.now(); const r = await fetch(B + p, { headers: t ? { Authorization: 'Bearer ' + t } : {} }); let j; try { j = await r.json(); } catch { j = null; } return { s: r.status, j, ms: Date.now() - t0 }; };

(async () => {
  const db = new Client({ connectionString: process.env.DB_URL });
  await db.connect();
  const tipo = (await db.query("select id from tipos_tarea where nombre_tarea='Inspección de enfermedad'")).rows[0].id;
  const PLANTA = 5, LOTE = 4, MARCA = 'PRUEBA_CONSULTA';
  try {
    let r = await get(`/plantas/${PLANTA}/enfermedades`, null); chk('sin token -> 401', r.s === 401, r);
    r = await get('/plantas/99999/enfermedades'); chk('planta inexistente -> 404', r.s === 404, r);
    r = await get('/lotes/99999/enfermedades'); chk('lote inexistente -> 404', r.s === 404, r);
    r = await get(`/plantas/${PLANTA}/enfermedades`); chk('planta sin registros -> []', r.s === 200 && Array.isArray(r.j), r);
    const base = r.j.length;

    // Registros de prueba: 3 detecciones (una anulada) con fechas distintas
    const ins = async (fecha, estado, texto) => {
      const t = (await db.query('insert into tareas (lote_id,planta_id,usuario_id,tipo_tarea_id,fecha_inicio,estado,observacion) values ($1,$2,2,$3,$4,\'FINALIZADA\',$5) returning id', [LOTE, PLANTA, tipo, fecha, MARCA])).rows[0].id;
      await db.query('insert into registros (tarea_id,texto_1,descripcion,fecha_1,estado) values ($1,$2,$3,$4,$5)', [t, texto, MARCA, fecha, estado]);
    };
    await ins('2026-03-01', 'REGISTRADO', 'antracnosis');
    await ins('2026-05-01', 'REGISTRADO', 'alternariosis');
    await ins('2026-04-01', 'ANULADO', 'antracnosis');
    r = await get(`/plantas/${PLANTA}/enfermedades`);
    const mias = r.j.filter((x) => x.observacion === MARCA);
    chk('por planta: trae los registros y excluye los anulados', mias.length === 2, mias);
    chk('por planta: orden de más reciente a más antiguo', mias[0].fechaDeteccion === '2026-05-01' && mias[1].fechaDeteccion === '2026-03-01', mias);
    const c = mias[0];
    chk('por planta: trae planta, lote, enfermedad, nivel y científico', c.codigoPlanta && c.codigoLote && c.nombreLote && c.enfermedad && c.nivelImportancia && c.nombreCientifico, c);
    r = await get(`/lotes/${LOTE}/enfermedades`);
    chk('por lote: incluye los registros de la planta', r.j.filter((x) => x.observacion === MARCA).length === 2, r.j.length);
    chk('por lote: solo registros de ese lote', r.j.every((x) => x.loteId === LOTE), r.j.slice(0, 2));

    // Volumen: 2000 registros en la planta
    await db.query(`with t as (insert into tareas (lote_id,planta_id,usuario_id,tipo_tarea_id,fecha_inicio,estado,observacion)
        select ${LOTE},${PLANTA},2,${tipo},date '2020-01-01'+g,'FINALIZADA','${MARCA}' from generate_series(1,2000) g returning id, fecha_inicio)
      insert into registros (tarea_id,texto_1,descripcion,fecha_1,estado) select id,'antracnosis','${MARCA}',fecha_inicio,'REGISTRADO' from t`);
    const a = await get(`/plantas/${PLANTA}/enfermedades`);
    const b = await get(`/lotes/${LOTE}/enfermedades`);
    console.log(`  (volumen) por planta: ${a.j.length} registros en ${a.ms} ms · por lote: ${b.j.length} registros en ${b.ms} ms`);
    chk('volumen: por planta < 1500 ms con 2000 registros', a.s === 200 && a.ms < 1500, a.ms);
    chk('volumen: por lote < 1500 ms con 2000 registros', b.s === 200 && b.ms < 1500, b.ms);
  } finally {
    await db.query('delete from registros where tarea_id in (select id from tareas where observacion = $1)', [MARCA]);
    await db.query('delete from tareas where observacion = $1', [MARCA]);
    await db.end();
  }
  console.log(`\n${ok} PASS / ${fail} FAIL`);
})();
