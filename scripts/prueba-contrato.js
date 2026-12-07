/**
 * Prueba de extremo a extremo del backend de Sanidad contra el contrato del ERP.
 * Requiere: BD (copia de guanabana_prueba), scripts/mock-servicios.js y el backend en BASE (3010).
 * Los datos que crea quedan en la BD de prueba, por eso scripts/correr-pruebas.sh usa una copia desechable.
 */
const assert = require('assert');
const { Client } = require('pg');
const BASE = process.env.BASE || 'http://localhost:3010/api/v1';
const EST = 'u12'; // estudiante9 (dueño de las tareas 39 y 56)
const EST2 = 'u4'; // otro estudiante (no es dueño de esas tareas)
const DOC = 'u3'; // docente2
let ok = 0, fallos = 0;

async function api(method, path, tok, body) {
  const r = await fetch(BASE + path, {
    method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null; try { data = await r.json(); } catch {}
  return { s: r.status, d: data };
}
async function t(nombre, fn) {
  try { await fn(); ok++; console.log('  ✔', nombre); } catch (e) { fallos++; console.log('  ✘', nombre, '\n     ', e.message); }
}
const ahora = () => new Date().toISOString();
const hace = (h) => new Date(Date.now() - h * 3600e3).toISOString();

(async () => {
  const db = new Client({ host: 'localhost', user: 'postgres', password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  await db.connect();
  const q = async (s, p) => (await db.query(s, p)).rows;
  const antes = { tareas: +(await q('select count(*) c from tareas'))[0].c, registros: +(await q('select count(*) c from registros'))[0].c };
  const [{ id: antracnosis }] = await q("select id from fito_catalogo where codigo='ANTRACNOSIS'");
  const [{ id: perforador }] = await q("select id from fito_catalogo where codigo='PERFORADOR'");
  const [{ id: cobre }] = await q("select id from fito_catalogo where codigo='COBRE'");
  const [{ id: tareaOtroLote }] = await q("select t.id from tareas t where t.lote_id <> 1 and t.usuario_id = 12 limit 1");
  const P = 20; // planta del lote 1 sin afectaciones previas
  let det, det2;

  console.log('\nSesión');
  await t('sin token → 401', async () => assert.equal((await api('GET', '/fitosanitario/catalogo')).s, 401));
  await t('token inexistente → 401', async () => assert.equal((await api('GET', '/fitosanitario/catalogo', 'u9999')).s, 401));
  await t('login caído → 503', async () => assert.equal((await api('GET', '/fitosanitario/catalogo', 'boom')).s, 503));

  console.log('\nCatálogo');
  await t('lista fichas activas por tipo', async () => {
    const r = await api('GET', '/fitosanitario/catalogo?tipo=PLAGA', EST);
    assert.equal(r.s, 200); assert.ok(r.d.length >= 1 && r.d.every((x) => x.tipo === 'PLAGA'));
  });
  await t('el catálogo tiene todas las fichas del seed, sin duplicar ni tocar las que ya existían', async () => {
    const n = async (tipo) => +(await q("select count(*) c from fito_catalogo where tipo=$1", [tipo]))[0].c;
    assert.equal(await n('ENFERMEDAD'), 7);
    assert.equal(await n('PLAGA'), 10);
    assert.equal(await n('TRATAMIENTO'), 5);
    assert.equal(+(await q("select count(*) c from fito_catalogo where nombre_comun in ('Antracnosis','Perforador del fruto')"))[0].c, 2);
    assert.equal((await q("select insumo_id from fito_catalogo where codigo='COBRE'"))[0].insumo_id, 4);
    const [dif] = await q("select cardinality(relacionados) n from fito_catalogo where nombre_comun='Difenoconazol 250 EC'");
    assert.equal(dif.n, 2);
  });
  await t('estudiante no puede crear fichas (403)', async () =>
    assert.equal((await api('POST', '/catalogo/enfermedades', EST, { nombreComun: 'Prueba X' })).s, 403));
  await t('docente crea tratamiento con insumoId real', async () => {
    const r = await api('POST', '/catalogo/tratamientos', DOC, { nombreComun: 'Cobre prueba', insumoId: 4 });
    assert.equal(r.s, 201); assert.equal(r.d.insumoId, 4);
  });
  await t('insumoId inexistente → 400', async () =>
    assert.equal((await api('POST', '/catalogo/tratamientos', DOC, { nombreComun: 'Cobre malo', insumoId: 9999 })).s, 400));

  console.log('\nDetección');
  await t('registra detección (201) con estado ABIERTA y registrado_por = sesión', async () => {
    const r = await api('POST', '/fitosanitario/afectaciones', EST, { tarea_id: 39, planta_id: P, catalogo_id: antracnosis, severidad: 'MODERADA', fecha: hace(2), observacion: 'Manchas' });
    assert.equal(r.s, 201, JSON.stringify(r.d)); det = r.d;
    assert.equal(det.estado, 'ABIERTA'); assert.equal(det.registrado_por, 12); assert.equal(det.tipo, 'ENFERMEDAD');
    assert.match(det.codigo_planta, /^T001-L1-F\d+C\d+$/); assert.equal(det.eventos.length, 0);
  });
  await t('no acepta registrado_por del cliente (400)', async () =>
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P, catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora(), registrado_por: 3 })).s, 400));
  await t('hallazgo fuera de tarea (tarea_id omitido) → 201', async () => {
    const r = await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P + 1, catalogo_id: perforador, severidad: 'LEVE', fecha: hace(1) });
    assert.equal(r.s, 201); assert.equal(r.d.tarea_id, null);
  });
  await t('tarea de otro usuario → 400', async () =>
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST2, { tarea_id: 39, planta_id: P, catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora() })).s, 400));
  await t('tarea de otro lote → 400', async () =>
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST, { tarea_id: tareaOtroLote, planta_id: P, catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora() })).s, 400));
  await t('tarea inexistente → 400', async () =>
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST, { tarea_id: 999999, planta_id: P, catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora() })).s, 400));
  await t('ficha de tratamiento no sirve para detección → 400', async () =>
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P, catalogo_id: cobre, severidad: 'LEVE', fecha: ahora() })).s, 400));
  await t('severidad inválida / sin severidad → 400', async () => {
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P, catalogo_id: antracnosis, severidad: 'GRAVE', fecha: ahora() })).s, 400);
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P, catalogo_id: antracnosis, fecha: ahora() })).s, 400);
  });
  await t('planta inexistente → 400; fecha futura → 400', async () => {
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: 999999, catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora() })).s, 400);
    assert.equal((await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P, catalogo_id: antracnosis, severidad: 'LEVE', fecha: new Date(Date.now() + 5 * 864e5).toISOString() })).s, 400);
  });
  await t('reintento con el mismo id_cliente no duplica', async () => {
    const idc = '11111111-1111-4111-8111-111111111111';
    const b = { planta_id: P + 2, catalogo_id: antracnosis, severidad: 'LEVE', fecha: hace(3), id_cliente: idc };
    const a = await api('POST', '/fitosanitario/afectaciones', EST, b);
    const c = await api('POST', '/fitosanitario/afectaciones', EST, b);
    assert.equal(a.s, 201); assert.equal(c.d.duplicado, true); assert.equal(c.d.id, a.d.id);
    assert.equal((await q('select count(*)::int c from fito_afectaciones where id_cliente=$1', [idc]))[0].c, 1);
  });

  console.log('\nTratamiento');
  await t('registra tratamiento → EN_SEGUIMIENTO, tratamientos=1', async () => {
    const r = await api('POST', `/fitosanitario/afectaciones/${det.id}/tratamientos`, EST, { tarea_id: 56, insumo_id: 4, dosis: 2.5, dosis_unidad: 'g/L', fecha: hace(1.5) });
    assert.equal(r.s, 201, JSON.stringify(r.d)); assert.equal(r.d.estado, 'EN_SEGUIMIENTO'); assert.equal(r.d.tratamientos, 1);
    assert.equal(r.d.eventos[0].tipo_evento, 'TRATAMIENTO'); assert.equal(r.d.eventos[0].insumo, 'Fungicida cúprico'); assert.equal(r.d.eventos[0].dosis, 2.5);
  });
  await t('dosis 0, sin unidad o insumo inexistente → 400', async () => {
    const base = { tarea_id: 56, insumo_id: 4, dosis: 1, dosis_unidad: 'g/L', fecha: ahora() };
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${det.id}/tratamientos`, EST, { ...base, dosis: 0 })).s, 400);
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${det.id}/tratamientos`, EST, { ...base, dosis_unidad: '' })).s, 400);
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${det.id}/tratamientos`, EST, { ...base, insumo_id: 9999 })).s, 400);
  });
  await t('catalogo_id de una enfermedad en un tratamiento → 400', async () =>
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${det.id}/tratamientos`, EST, { tarea_id: 56, insumo_id: 4, dosis: 1, dosis_unidad: 'g/L', fecha: ahora(), catalogo_id: antracnosis })).s, 400));
  await t('afectación inexistente → 404', async () =>
    assert.equal((await api('POST', '/fitosanitario/afectaciones/999999/tratamientos', EST, { tarea_id: 56, insumo_id: 4, dosis: 1, dosis_unidad: 'g/L', fecha: ahora() })).s, 404));

  console.log('\nSeguimiento');
  await t('MEJORO con severidad nueva pasa a ser la actual', async () => {
    const r = await api('POST', `/fitosanitario/afectaciones/${det.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'MEJORO', severidad: 'LEVE', fecha: hace(1) });
    assert.equal(r.s, 201, JSON.stringify(r.d)); assert.equal(r.d.estado, 'EN_SEGUIMIENTO'); assert.equal(r.d.severidad, 'LEVE'); assert.equal(r.d.severidad_inicial, 'MODERADA');
  });
  await t('resultado inválido → 400', async () =>
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${det.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'BIEN', fecha: ahora() })).s, 400));
  await t('CONTROLADA resuelve la afectación', async () => {
    const r = await api('POST', `/fitosanitario/afectaciones/${det.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'CONTROLADA', fecha: hace(0.5) });
    assert.equal(r.d.estado, 'RESUELTA'); assert.equal(r.d.activa, false); assert.ok(r.d.fecha_resolucion);
  });
  await t('no se puede tratar ni reinspeccionar una resuelta (409)', async () => {
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${det.id}/tratamientos`, EST, { tarea_id: 56, insumo_id: 4, dosis: 1, dosis_unidad: 'g/L', fecha: ahora() })).s, 409);
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${det.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'MEJORO', fecha: ahora() })).s, 409);
  });
  await t('falsa alarma: DESCARTADA sin tratamiento → RESUELTA', async () => {
    const d = await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P + 3, catalogo_id: perforador, severidad: 'LEVE', fecha: hace(4) });
    const r = await api('POST', `/fitosanitario/afectaciones/${d.d.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'DESCARTADA', fecha: hace(3) });
    assert.equal(r.d.estado, 'RESUELTA'); assert.equal(r.d.tratamientos, 0);
  });
  await t('DEF-23: MEJORO/SIN_CAMBIOS/EMPEORO/CONTROLADA sin tratamiento → 409 y sigue ABIERTA', async () => {
    const d = await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P + 5, catalogo_id: perforador, severidad: 'LEVE', fecha: hace(4) });
    for (const resultado of ['MEJORO', 'SIN_CAMBIOS', 'EMPEORO', 'CONTROLADA']) {
      const r = await api('POST', `/fitosanitario/afectaciones/${d.d.id}/seguimientos`, EST, { tarea_id: 39, resultado, fecha: hace(3) });
      assert.equal(r.s, 409, `${resultado}: ${r.s}`); assert.match(r.d.message, /primero registra el tratamiento/);
    }
    assert.equal((await api('GET', `/fitosanitario/afectaciones/${d.d.id}`, EST)).d.estado, 'ABIERTA');
  });

  console.log('\nConsulta');
  await t('afectaciones-abiertas de una planta', async () => {
    const r = await api('GET', `/fitosanitario/afectaciones-abiertas?planta_id=${P + 1}`, EST);
    assert.equal(r.s, 200); assert.ok(r.d.length === 1 && r.d[0].estado === 'ABIERTA');
  });
  await t('listado por lote con filtro de estado y tipo', async () => {
    const r = await api('GET', '/fitosanitario/afectaciones?lote_id=1&estado=RESUELTA&tipo=ENFERMEDAD', EST);
    assert.equal(r.s, 200); assert.ok(r.d.length >= 2 && r.d.every((x) => x.estado === 'RESUELTA' && x.tipo === 'ENFERMEDAD'));
  });
  await t('detalle con línea de tiempo ordenada', async () => {
    const r = await api('GET', `/fitosanitario/afectaciones/${det.id}`, EST);
    assert.deepEqual(r.d.eventos.map((e) => e.tipo_evento), ['TRATAMIENTO', 'SEGUIMIENTO', 'SEGUIMIENTO']);
  });
  await t('resumen para las listas de la app (lotes y plantas)', async () => {
    const r = await api('GET', '/fitosanitario/resumen?lote_id=1', EST);
    assert.equal(r.s, 200);
    const l1 = r.d.lotes.find((x) => x.lote_id === 1);
    assert.ok(l1.enfermedades >= 1 && l1.plagas >= 1 && l1.activas >= 1);
    const p9 = r.d.plantas.find((x) => x.planta_id === 9);
    assert.equal(p9.enfermedades, 1);
    assert.equal(p9.activas, p9.abiertas + p9.en_seguimiento);
    assert.ok(r.d.plantas.every((x) => x.planta_id !== undefined));
  });
  await t('contexto del lote para el chatbot', async () => {
    const r = await api('GET', '/fitosanitario/lotes/1/contexto', EST);
    assert.equal(r.s, 200); assert.equal(r.d.lote.codigoLote, 'T001-L1'); assert.ok(r.d.afectaciones.length > 0);
  });

  console.log('\nValidar / anular');
  det2 = (await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: P + 4, catalogo_id: antracnosis, severidad: 'SEVERA', fecha: hace(5) })).d;
  // DEF-23: sin tratamiento el único seguimiento posible es DESCARTADA (antes era EMPEORO).
  const seg = (await api('POST', `/fitosanitario/afectaciones/${det2.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'DESCARTADA', fecha: hace(4) })).d;
  const segId = seg.eventos[0].id;
  await t('el estudiante no puede validar ni anular (403)', async () =>
    assert.equal((await api('PATCH', `/fitosanitario/eventos/${segId}/estado`, EST, { estado: 'VALIDADO' })).s, 403));
  await t('docente valida un evento', async () => {
    const r = await api('PATCH', `/fitosanitario/eventos/${segId}/estado`, DOC, { estado: 'VALIDADO' });
    assert.equal(r.s, 200); assert.equal(r.d.eventos[0].estado, 'VALIDADO');
  });
  await t('anular exige motivo (400)', async () =>
    assert.equal((await api('PATCH', `/fitosanitario/eventos/${segId}/estado`, DOC, { estado: 'ANULADO' })).s, 400));
  await t('anular un seguimiento lo saca del cálculo (vuelve a ABIERTA)', async () => {
    const r = await api('PATCH', `/fitosanitario/eventos/${segId}/estado`, DOC, { estado: 'ANULADO', motivo: 'Error de digitación' });
    assert.equal(r.s, 200); assert.equal(r.d.estado, 'ABIERTA');
  });
  await t('un evento anulado no vuelve a cambiar (409)', async () =>
    assert.equal((await api('PATCH', `/fitosanitario/eventos/${segId}/estado`, DOC, { estado: 'VALIDADO' })).s, 409));
  await t('anular la detección anula la afectación y bloquea nuevos eventos', async () => {
    const r = await api('PATCH', `/fitosanitario/eventos/${det2.id}/estado`, DOC, { estado: 'ANULADO', motivo: 'Planta equivocada' });
    assert.equal(r.d.estado, 'ANULADA');
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${det2.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'MEJORO', fecha: ahora() })).s, 409);
  });
  await t('quedó auditoría de altas y anulaciones', async () => {
    const [{ c }] = await q("select count(*)::int c from auditoria where tabla_afectada='fito_afectaciones' and descripcion like '%nulación%'");
    assert.ok(c >= 2);
  });

  console.log('\nPrueba de aceptación del compañero (tarea 56, planta F03C04, afectación 4)');
  const ERP = (process.env.ERP_URL || 'http://localhost:3106/agronomia');
  const erp = async (method, path, tok, body) => {
    const r = await fetch(ERP + path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` }, body: body ? JSON.stringify(body) : undefined });
    return { s: r.status, d: await r.json().catch(() => null) };
  };
  await t('mis-tareas muestra el tratamiento con su planta y su insumo', async () => {
    const r = await erp('GET', '/mis-tareas', EST);
    const tar = r.d.find((x) => x.id === 56);
    assert.equal(tar.app_registro, 'SANIDAD');
    assert.equal(tar.plantas[0].id, 16);
    assert.equal(tar.insumos[0].insumo_id, 5);
  });
  await t('registrar TRATAMIENTO, gasto y finalizar deja la afectación EN_SEGUIMIENTO', async () => {
    const r = await api('POST', '/fitosanitario/afectaciones/4/tratamientos', EST, { tarea_id: 56, insumo_id: 5, dosis: 2.5, dosis_unidad: 'g/L', fecha: ahora() });
    assert.equal(r.s, 201); assert.equal(r.d.estado, 'EN_SEGUIMIENTO');
    assert.equal((await erp('POST', '/tareas/56/insumos', EST, { insumo_id: 5, cantidad_usada: 0.2 })).s, 201);
    assert.equal((await erp('PATCH', '/tareas/56/estado', EST, { estado: 'FINALIZADA', fecha_finalizacion: ahora() })).s, 200);
    assert.equal((await erp('GET', '/mis-tareas', EST)).d.find((x) => x.id === 56).estado, 'FINALIZADA');
  });
  await t('el stock simulado bajó y la tabla real insumos no se tocó', async () => {
    const i = (await erp('GET', '/insumos', EST)).d.find((x) => x.id === 5);
    assert.equal(i.stock_actual, 1.3);
    assert.equal(+(await q('select stock_actual s from insumos where id=5'))[0].s, 1.5);
  });
  await t('SEGUIMIENTO CONTROLADA la deja RESUELTA y ya no admite eventos', async () => {
    const r = await api('POST', '/fitosanitario/afectaciones/4/seguimientos', EST, { tarea_id: 39, resultado: 'CONTROLADA', fecha: ahora() });
    assert.equal(r.d.estado, 'RESUELTA');
    const [{ estado_afectacion: v }] = await q('select estado_afectacion from v_fito_afectaciones_estado where afectacion_id=4');
    assert.equal(v, 'RESUELTA');
    assert.equal((await api('POST', '/fitosanitario/afectaciones/4/seguimientos', EST, { tarea_id: 39, resultado: 'MEJORO', fecha: ahora() })).s, 409);
  });
  await t('la base rechaza un SEGUIMIENTO de otra planta o sin resultado', async () => {
    const ins = (planta, resultado) => db.query(
      `INSERT INTO fito_afectaciones (tipo_evento, afectacion_id, planta_id, lote_id, resultado, registrado_por) VALUES ('SEGUIMIENTO', 1, $1, 1, $2, 12)`, [planta, resultado]);
    await assert.rejects(ins(10, 'MEJORO'), /misma planta/);
    await assert.rejects(ins(9, null), /chk_fito_evento/);
  });

  console.log('\nRobustez');
  await t('los errores traen message como texto o lista (formato del ERP)', async () => {
    const r = await api('POST', '/fitosanitario/afectaciones', EST, {});
    assert.equal(r.s, 400); assert.ok(Array.isArray(r.d.message));
    assert.equal(typeof (await api('GET', '/fitosanitario/catalogo')).d.message, 'string');
  });
  await t('un evento de un día anterior a la detección se rechaza; el mismo día no', async () => {
    const d = (await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: 21, catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora() })).d;
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${d.id}/tratamientos`, EST, { tarea_id: 56, insumo_id: 5, dosis: 1, dosis_unidad: 'g/L', fecha: hace(72) })).s, 400);
    // DEF-23: sin tratamiento solo DESCARTADA (lo que se prueba aquí es la fecha del mismo día).
    assert.equal((await api('POST', `/fitosanitario/afectaciones/${d.id}/seguimientos`, EST, { tarea_id: 39, resultado: 'DESCARTADA', fecha: hace(0.01) })).s, 201);
  });
  await t('envíos simultáneos con el mismo id_cliente crean un solo registro', async () => {
    const id = '3f2b1c9e-7a44-4e1f-9d21-1a2b3c4d5e6f';
    const b = { planta_id: 22, catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora(), id_cliente: id };
    const rs = await Promise.all([1, 2, 3, 4].map(() => api('POST', '/fitosanitario/afectaciones', EST, b)));
    assert.ok(rs.every((r) => r.s === 201), rs.map((r) => r.s).join());
    assert.equal(+(await q('select count(*) c from fito_afectaciones where id_cliente=$1', [id]))[0].c, 1);
  });

  console.log('\nIntegridad');
  await t('Sanidad no escribió en tareas ni registros del ERP', async () => {
    const d = { tareas: +(await q('select count(*) c from tareas'))[0].c, registros: +(await q('select count(*) c from registros'))[0].c };
    assert.deepEqual(d, antes);
  });
  await t('rutas retiradas ya no existen (lotes/plantas/configuración/afectaciones antiguas)', async () => {
    for (const p of ['/lotes', '/plantas/1', '/configuracion/reinspeccion', '/afectaciones/enfermedades', '/productos'])
      assert.equal((await api('GET', p, EST)).s, 404, p);
  });

  await db.end();
  console.log(`\n${ok} correctas, ${fallos} con fallo`);
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
