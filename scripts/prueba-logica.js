/**
 * Lógica de negocio de Sanidad de punta a punta (API → BD), certificación final, Fase 4.
 * Mismo entorno que la suite de contrato (copia desechable + login y ERP simulados). ESCRIBE en la BD de prueba.
 * Uso:  DB_PASSWORD=... DB_NAME=<copia> node scripts/prueba-logica.js [--salida archivo.md]
 */
const { Client } = require('pg');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:3007/api/v1';
const salida = process.argv.includes('--salida') ? process.argv[process.argv.indexOf('--salida') + 1] : null;
// Solo estudiante9 tiene labores de tratamiento (56) e inspección (39) en el lote 1: la «segunda persona» que trata a la vez
// es otro teléfono del mismo estudiante. El bloqueo es por afectación, no por usuario. Los docentes sí son dos.
const EST = 'u12', EST2 = 'u12', DOC = 'u3', DOC2 = 'u2';
const lineas = [];
const log = (s) => { console.log(s); lineas.push(s); };
let ok = 0, fallos = 0;
function verifica(nombre, cond, detalle = '') { if (cond) { ok++; log(`  ✔ ${nombre}`); } else { fallos++; log(`  ✘ ${nombre} ${detalle}`); } }

async function api(method, path, tok, body) {
  const r = await fetch(BASE + path, { method, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}
const uuid = () => crypto.randomUUID();
const hace = (h) => new Date(Date.now() - h * 3600e3).toISOString();

(async () => {
  const db = new Client({ host: process.env.DB_HOST || 'localhost', user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  await db.connect();
  if (!/tmp|cierre/.test(process.env.DB_NAME || '')) { console.error('Solo contra una copia desechable'); process.exit(2); }
  const q = async (s, p) => (await db.query(s, p)).rows;
  const [{ id: ant }] = await q("select id from fito_catalogo where codigo='ANTRACNOSIS'");
  const plantas = (await q('select id from plantas where lote_id = 1 order by id desc limit 40')).map((x) => x.id);
  let pi = 0;
  const planta = () => plantas[pi++ % plantas.length];
  const vista = async (id) => (await q('select * from v_fito_afectaciones_estado where afectacion_id = $1', [id]))[0];
  const auditoria = async () => +(await q("select count(*) c from auditoria where tabla_afectada = 'fito_afectaciones'"))[0].c;
  const detectar = async (extra = {}, tok = EST) => api('POST', '/fitosanitario/afectaciones', tok, { planta_id: planta(), catalogo_id: ant, severidad: 'MODERADA', fecha: hace(48), id_cliente: uuid(), ...extra });
  const tratar = (id, extra = {}, tok = EST) => api('POST', `/fitosanitario/afectaciones/${id}/tratamientos`, tok, { tarea_id: 56, insumo_id: 4, dosis: 1, dosis_unidad: 'L', fecha: hace(24), id_cliente: uuid(), ...extra });
  const seguir = (id, resultado, extra = {}, tok = EST) => api('POST', `/fitosanitario/afectaciones/${id}/seguimientos`, tok, { tarea_id: 39, resultado, fecha: hace(1), id_cliente: uuid(), ...extra });
  const estado = (ev, est, motivo, tok = DOC) => api('PATCH', `/fitosanitario/eventos/${ev}/estado`, tok, { estado: est, ...(motivo ? { motivo } : {}) });

  // ───────── 1. Cada funcionalidad: qué debería pasar ─────────
  log('\n## 1. Funcionalidades de punta a punta');
  const a0 = await auditoria();
  const d1 = await detectar();
  verifica('Detección → afectación ABIERTA, severidad inicial = actual, sin tratamientos', d1.s === 201 && d1.d.estado === 'ABIERTA' && d1.d.severidad === 'MODERADA' && d1.d.tratamientos === 0, JSON.stringify(d1.d).slice(0, 200));
  verifica('… el lote se toma de la planta (no lo manda la app)', (await vista(d1.d.id)).lote_id === (await q('select lote_id from plantas where id=$1', [d1.d.planta_id]))[0].lote_id);
  verifica('… registrado_por = usuario de la sesión (12)', (await vista(d1.d.id)).registrado_por === 12);
  const t1 = await tratar(d1.d.id);
  verifica('Tratamiento → EN_SEGUIMIENTO y tratamientos = 1', t1.s === 201 && t1.d.estado === 'EN_SEGUIMIENTO' && t1.d.tratamientos === 1, `${t1.s} ${JSON.stringify(t1.d?.message ?? '')}`);
  const s1 = await seguir(d1.d.id, 'EMPEORO', { severidad: 'SEVERA' });
  verifica('Seguimiento EMPEORO con severidad nueva → sigue EN_SEGUIMIENTO, severidad actual SEVERA, inicial MODERADA', s1.s === 201 && s1.d.estado === 'EN_SEGUIMIENTO' && s1.d.severidad === 'SEVERA' && s1.d.severidad_inicial === 'MODERADA');
  const t2 = await tratar(d1.d.id, { fecha: hace(0.5) });
  verifica('… y admite un nuevo tratamiento (tratamientos = 2)', t2.s === 201 && t2.d.tratamientos === 2);
  const s2 = await seguir(d1.d.id, 'CONTROLADA', { fecha: hace(0.1) });
  verifica('Seguimiento CONTROLADA → RESUELTA con fecha de resolución', s2.s === 201 && s2.d.estado === 'RESUELTA' && !!s2.d.fecha_resolucion);
  verifica('Cada alta dejó una fila en auditoría (5 eventos → +5)', (await auditoria()) - a0 === 5, `${(await auditoria()) - a0}`);
  const d2 = await detectar();
  const s3 = await seguir(d2.d.id, 'DESCARTADA');
  verifica('Falsa alarma: DESCARTADA sin tratamiento → RESUELTA', s3.s === 201 && s3.d.estado === 'RESUELTA');
  const d3 = await detectar();
  const s4 = await seguir(d3.d.id, 'SIN_CAMBIOS');
  verifica('SIN_CAMBIOS sin tratamiento → EN_SEGUIMIENTO (hubo un evento)', s4.s === 201 && s4.d.estado === 'EN_SEGUIMIENTO');
  const hallazgo = await detectar({ tarea_id: undefined });
  verifica('Hallazgo fuera de tarea: tarea_id NULL', hallazgo.s === 201 && (await vista(hallazgo.d.id)).tarea_id === null);
  const conTarea = await detectar({ tarea_id: 39 });
  verifica('Detección dentro de la inspección: guarda tarea_id', conTarea.s === 201 && (await vista(conTarea.d.id)).tarea_id === 39);

  // ───────── 2. Estados y transiciones ─────────
  log('\n## 2. Estados y transiciones');
  verifica('RESUELTA no admite tratamiento (409)', (await tratar(d1.d.id)).s === 409);
  verifica('RESUELTA no admite seguimiento (409)', (await seguir(d1.d.id, 'MEJORO')).s === 409);
  // Anular el seguimiento que la resolvió la reabre (la vista no cuenta eventos anulados).
  const segCtrl = s2.d.eventos.find((e) => e.resultado === 'CONTROLADA').id;
  const an1 = await estado(segCtrl, 'ANULADO', 'se registró por error');
  verifica('Anular el seguimiento CONTROLADA reabre la afectación (EN_SEGUIMIENTO)', an1.s === 200 && an1.d.estado === 'EN_SEGUIMIENTO', `${an1.s} ${an1.d?.estado}`);
  verifica('Un evento anulado no vuelve a cambiar (409)', (await estado(segCtrl, 'VALIDADO')).s === 409);
  verifica('Anular dos veces el mismo evento (409)', (await estado(segCtrl, 'ANULADO', 'otra vez')).s === 409);
  const val = await estado(t1.d.eventos.find((e) => e.tipo_evento === 'TRATAMIENTO').id, 'VALIDADO');
  verifica('Validar un tratamiento no cambia el estado de la afectación', val.s === 200 && val.d.estado === 'EN_SEGUIMIENTO');
  verifica('Validar dos veces (409)', (await estado(t1.d.eventos.find((e) => e.tipo_evento === 'TRATAMIENTO').id, 'VALIDADO')).s === 409);
  const d4 = await detectar();
  await tratar(d4.d.id);
  const anDet = await estado(d4.d.id, 'ANULADO', 'planta equivocada');
  verifica('Anular la DETECCION anula toda la afectación (ANULADA)', anDet.s === 200 && anDet.d.estado === 'ANULADA');
  verifica('… y bloquea tratamientos (409)', (await tratar(d4.d.id)).s === 409);
  verifica('… y seguimientos (409)', (await seguir(d4.d.id, 'MEJORO')).s === 409);
  const trD4 = anDet.d.eventos.find((e) => e.tipo_evento === 'TRATAMIENTO').id;
  verifica('… y no deja validar sus eventos (409, INC-09)', (await estado(trD4, 'VALIDADO')).s === 409);
  verifica('… pero sí anular sus eventos sueltos (200)', (await estado(trD4, 'ANULADO', 'limpieza')).s === 200);
  const d5 = await detectar();
  const t5 = await tratar(d5.d.id);
  const anTr = await estado(t5.d.eventos.find((e) => e.tipo_evento === 'TRATAMIENTO').id, 'ANULADO', 'dosis mal anotada');
  verifica('Anular el único tratamiento → vuelve a ABIERTA y tratamientos = 0', anTr.s === 200 && anTr.d.estado === 'ABIERTA' && anTr.d.tratamientos === 0);
  verifica('Un estudiante no valida ni anula (403)', (await estado(d5.d.id, 'VALIDADO', null, EST)).s === 403);
  const sinSev = await seguir(d5.d.id, 'MEJORO');
  verifica('Seguimiento sin severidad conserva la severidad anterior', sinSev.s === 201 && sinSev.d.severidad === 'MODERADA');
  const orden = await q(`select count(*) c from v_fito_afectaciones_estado where estado_afectacion not in ('ABIERTA','EN_SEGUIMIENTO','RESUELTA','ANULADA')`);
  verifica('Ninguna afectación de la base en un estado fuera de los 4 posibles', +orden[0].c === 0);
  const imposibles = await q(`select count(*) c from v_fito_afectaciones_estado v where (v.estado_afectacion = 'RESUELTA' and v.fecha_resolucion is null) or (v.estado_afectacion <> 'RESUELTA' and v.fecha_resolucion is not null)`);
  verifica('RESUELTA siempre tiene fecha de resolución y las demás nunca', +imposibles[0].c === 0);
  const huerfanos = await q(`select count(*) c from fito_afectaciones e left join fito_afectaciones d on d.id = e.afectacion_id where e.tipo_evento <> 'DETECCION' and (d.id is null or d.tipo_evento <> 'DETECCION' or d.planta_id <> e.planta_id)`);
  verifica('Ningún tratamiento/seguimiento huérfano o de otra planta', +huerfanos[0].c === 0);
  const tardio = await seguir(d5.d.id, 'CONTROLADA', { fecha: hace(100) });
  verifica('Un seguimiento con fecha anterior a la detección se rechaza (400)', tardio.s === 400);

  // ───────── 3. Repetir la misma operación ─────────
  log('\n## 3. Repetir la misma operación dos veces seguidas');
  const idc = uuid();
  const pl = planta();
  const r1 = await detectar({ planta_id: pl, id_cliente: idc });
  const aAntes = await auditoria();
  const r2 = await detectar({ planta_id: pl, id_cliente: idc });
  verifica('Mismo envío (mismo id_cliente) → mismo registro, duplicado=true, sin auditoría nueva', r2.s === 201 && r2.d.id === r1.d.id && r2.d.duplicado === true && (await auditoria()) === aAntes);
  const idt = uuid();
  const tA = await tratar(r1.d.id, { id_cliente: idt });
  const tB = await tratar(r1.d.id, { id_cliente: idt });
  verifica('Mismo tratamiento reenviado → tratamientos sigue en 1', tA.s === 201 && tB.d.tratamientos === 1 && tB.d.duplicado === true);
  const sinId1 = await detectar({ planta_id: pl, id_cliente: undefined });
  const sinId2 = await detectar({ planta_id: pl, id_cliente: undefined });
  verifica('Sin id_cliente, dos envíos iguales crean dos afectaciones (la app siempre manda id_cliente)', sinId1.d.id !== sinId2.d.id);
  log('  · La misma enfermedad puede quedar abierta dos veces en una planta si dos personas la reportan: ver P06.');

  // ───────── 4. Coherencia contra la base ─────────
  log('\n## 4. Coherencia después de las operaciones');
  const res = await api('GET', '/fitosanitario/resumen?lote_id=1', EST);
  const lote1 = res.d.lotes.find((l) => l.lote_id === 1);
  const [cuenta] = await q(`select count(*) filter (where estado_afectacion in ('ABIERTA','EN_SEGUIMIENTO'))::int activas,
      count(*) filter (where estado_afectacion = 'ABIERTA')::int abiertas, count(*) filter (where estado_afectacion = 'EN_SEGUIMIENTO')::int en_seg
      from v_fito_afectaciones_estado where lote_id = 1`);
  verifica('El resumen del lote cuadra con la vista (activas, abiertas, en seguimiento)', lote1.activas === cuenta.activas && lote1.abiertas === cuenta.abiertas && lote1.en_seguimiento === cuenta.en_seg, `${JSON.stringify(lote1)} vs ${JSON.stringify(cuenta)}`);
  const sumaPlantas = res.d.plantas.reduce((n, p) => n + p.activas, 0);
  verifica('La suma por planta = el total del lote', sumaPlantas === lote1.activas, `${sumaPlantas} vs ${lote1.activas}`);
  const lista = await api('GET', '/fitosanitario/afectaciones?lote_id=1&limite=500', EST);
  verifica('El listado del lote trae todas las afectaciones de la vista (incluidas anuladas)', lista.d.length === +(await q('select count(*) c from v_fito_afectaciones_estado where lote_id=1'))[0].c);
  const abiertas = await api('GET', '/fitosanitario/afectaciones-abiertas?lote_id=1', EST);
  verifica('«Abiertas» = ABIERTA + EN_SEGUIMIENTO del lote', abiertas.d.length === cuenta.activas && abiertas.d.every((a) => a.activa));
  const trat = await q(`select v.afectacion_id, v.tratamientos, (select count(*) from fito_afectaciones e where e.afectacion_id = v.afectacion_id and e.tipo_evento='TRATAMIENTO' and e.estado <> 'ANULADO')::int real from v_fito_afectaciones_estado v`);
  verifica('El conteo de tratamientos de la vista = tratamientos no anulados', trat.every((t) => t.tratamientos === t.real));
  const sinAud = await q(`select count(*) c from fito_afectaciones e where e.creado_en > now() - interval '1 hour' and not exists (select 1 from auditoria a where a.tabla_afectada='fito_afectaciones' and a.registro_id = e.id and a.accion = 'INSERT')`);
  verifica('Todo evento creado en esta corrida tiene su INSERT en auditoría', +sinAud[0].c === 0, `${sinAud[0].c} sin auditoría`);
  const anulados = await q(`select count(*) c from fito_afectaciones e where e.estado <> 'REGISTRADO' and e.creado_en > now() - interval '1 hour' and not exists (select 1 from auditoria a where a.tabla_afectada='fito_afectaciones' and a.registro_id = e.id and a.accion = 'UPDATE')`);
  verifica('Toda validación/anulación tiene su UPDATE en auditoría', +anulados[0].c === 0);

  // ───────── 5. Concurrencia ─────────
  log('\n## 5. Concurrencia (dos usuarios a la vez sobre el mismo registro)');
  // Cada carrera se repite varias veces: con una sola, el orden de llegada puede esconder el problema.
  const RONDAS = 8;
  let violaciones = 0, carreras = 0;
  for (let i = 0; i < RONDAS; i++) {
    const c1 = await detectar();
    await tratar(c1.d.id);
    const [x, y] = await Promise.all([seguir(c1.d.id, 'CONTROLADA', { fecha: hace(0.2) }, EST), tratar(c1.d.id, { fecha: hace(0.2) }, EST2)]);
    if (x.s === 201 && y.s === 201) {
      carreras++;
      // Ambos entraron: solo es correcto si el tratamiento se guardó ANTES que el seguimiento que la cerró.
      const ev = await q(`select tipo_evento, id from fito_afectaciones where afectacion_id = $1 and estado <> 'ANULADO' order by id`, [c1.d.id]);
      const idSeg = ev.find((e) => e.tipo_evento === 'SEGUIMIENTO').id;
      const idTrat = Math.max(...ev.filter((e) => e.tipo_evento === 'TRATAMIENTO').map((e) => e.id));
      if (idTrat > idSeg) violaciones++;
    }
  }
  verifica(`CONTROLADA y un tratamiento a la vez (${RONDAS} rondas): nunca entra un tratamiento después del seguimiento que la resolvió`, violaciones === 0, `${violaciones} violaciones en ${carreras} rondas con los dos 201`);
  let dobleAnulacion = 0, malCodigo = 0;
  for (let i = 0; i < RONDAS; i++) {
    const c2 = await detectar();
    const [p, r] = await Promise.all([estado(c2.d.id, 'ANULADO', 'docente 1', DOC), estado(c2.d.id, 'ANULADO', 'docente 2', DOC2)]);
    const audC2 = +(await q(`select count(*) c from auditoria where tabla_afectada='fito_afectaciones' and registro_id=$1 and accion='UPDATE'`, [c2.d.id]))[0].c;
    if (audC2 !== 1) dobleAnulacion++;
    if ([p.s, r.s].sort().join() !== '200,409') malCodigo++;
  }
  verifica(`Dos docentes anulan a la vez (${RONDAS} rondas): uno 200 y otro 409, una sola auditoría`, dobleAnulacion === 0 && malCodigo === 0, `${dobleAnulacion} con doble auditoría, ${malCodigo} con códigos distintos de 200/409`);
  const c3 = await detectar();
  const [v1, v2] = await Promise.all([estado(c3.d.id, 'VALIDADO', null, DOC), estado(c3.d.id, 'ANULADO', 'a la vez', DOC2)]);
  const finC3 = (await q('select estado from fito_afectaciones where id=$1', [c3.d.id]))[0].estado;
  verifica('Validar y anular a la vez: termina en un estado coherente (si se anuló, queda ANULADO)', ['VALIDADO', 'ANULADO'].includes(finC3) && !(v2.s === 200 && finC3 !== 'ANULADO'), `${v1.s} ${v2.s} → ${finC3}`);
  const c4 = await detectar();
  const [an, tr] = await Promise.all([estado(c4.d.id, 'ANULADO', 'planta errada', DOC), tratar(c4.d.id, {}, EST2)]);
  const evC4 = await q('select tipo_evento, estado from fito_afectaciones where id = $1 or afectacion_id = $1', [c4.d.id]);
  verifica('Anular la detección mientras otro trata: la afectación queda ANULADA (no se pierde ni queda abierta)', (await vista(c4.d.id)).estado_afectacion === 'ANULADA', `${an.s} ${tr.s} ${JSON.stringify(evC4)}`);
  const idcC = uuid();
  const plC = planta();
  const dobles = await Promise.all(Array.from({ length: 5 }, () => detectar({ planta_id: plC, id_cliente: idcC })));
  verifica('5 envíos simultáneos del mismo registro → 1 fila', +(await q('select count(*) c from fito_afectaciones where id_cliente=$1', [idcC]))[0].c === 1 && dobles.every((d) => d.s === 201));
  const c5 = await detectar();
  const diez = await Promise.all(Array.from({ length: 10 }, (_, i) => tratar(c5.d.id, {}, i % 2 ? EST : EST2)));
  verifica('10 tratamientos distintos a la vez → 10 filas, ninguno perdido', diez.every((d) => d.s === 201) && (await vista(c5.d.id)).tratamientos === 10, `${diez.map((d) => d.s).join(',')}`);

  // ───────── 6. uuid del evento (v13, para las fotos sin conexión) ─────────
  log('\n## 6. uuid del evento (v13)');
  const sinNulos = await q('select count(*) filas, count(uuid) con_uuid, count(distinct uuid) distintos from fito_afectaciones');
  verifica('Todas las filas tienen uuid, sin repetir', sinNulos[0].filas === sinNulos[0].con_uuid && sinNulos[0].filas === sinNulos[0].distintos, JSON.stringify(sinNulos[0]));
  const uDet = uuid();
  const u1 = await detectar({ uuid: uDet, id_cliente: uDet });
  verifica('Detección con uuid → lo devuelve en evento (id = id de la afectación)', u1.s === 201 && u1.d.evento?.uuid === uDet && u1.d.evento?.id === u1.d.id && u1.d.evento?.tipo_evento === 'DETECCION', JSON.stringify(u1.d?.evento ?? u1.d).slice(0, 160));
  verifica('… y lo guarda en la base', (await q('select uuid from fito_afectaciones where id=$1', [u1.d.id]))[0]?.uuid === uDet);
  const u2 = await detectar({ uuid: uDet, id_cliente: undefined });
  verifica('Repetir con el mismo uuid (sin id_cliente) no duplica: mismo evento, duplicado = true', u2.s === 201 && u2.d.evento?.id === u1.d.id && u2.d.duplicado === true && +(await q('select count(*) c from fito_afectaciones where uuid=$1', [uDet]))[0].c === 1, `${u2.s} ${JSON.stringify(u2.d?.evento)}`);
  const u3 = await detectar({ uuid: uuid() });
  verifica('uuid distinto del id_cliente → 400 en español', u3.s === 400 && /deben ser iguales/.test(String(u3.d?.message)), `${u3.s} ${JSON.stringify(u3.d?.message)}`);
  const u4 = await detectar({ uuid: 'no-es-uuid', id_cliente: undefined });
  verifica('uuid mal escrito → 400', u4.s === 400 && /uuid del evento/.test(String(u4.d?.message)), `${u4.s} ${JSON.stringify(u4.d?.message)}`);
  const idViejo = uuid();
  const u5 = await detectar({ id_cliente: idViejo });
  verifica('App anterior (solo id_cliente): el uuid del evento es el mismo id_cliente', u5.s === 201 && u5.d.evento?.uuid === idViejo, JSON.stringify(u5.d?.evento));
  const u6 = await api('POST', '/fitosanitario/afectaciones', EST, { planta_id: planta(), catalogo_id: ant, severidad: 'LEVE', fecha: hace(2) });
  verifica('Sin uuid ni id_cliente: la base pone uno y se devuelve', u6.s === 201 && /^[0-9a-f-]{36}$/.test(u6.d.evento?.uuid ?? ''), JSON.stringify(u6.d?.evento));
  const uTr = uuid();
  const u7 = await tratar(u1.d.id, { uuid: uTr, id_cliente: uTr });
  const evTr = (await q('select id from fito_afectaciones where uuid=$1', [uTr]))[0];
  verifica('Tratamiento: evento con su propio id (distinto de la afectación) y su uuid', u7.s === 201 && u7.d.evento?.tipo_evento === 'TRATAMIENTO' && u7.d.evento?.id === evTr?.id && u7.d.evento.id !== u1.d.id && u7.d.id === u1.d.id, JSON.stringify(u7.d?.evento));
  const u8 = await tratar(u1.d.id, { uuid: uTr, id_cliente: uTr });
  verifica('… repetirlo devuelve el mismo evento y no agrega tratamientos', u8.d?.evento?.id === evTr?.id && u8.d?.duplicado === true && (await vista(u1.d.id)).tratamientos === 1, JSON.stringify(u8.d?.evento));
  const uSg = uuid();
  const u9 = await seguir(u1.d.id, 'MEJORO', { uuid: uSg, id_cliente: uSg });
  verifica('Seguimiento: evento SEGUIMIENTO con su uuid; los eventos de la afectación traen uuid', u9.s === 201 && u9.d.evento?.tipo_evento === 'SEGUIMIENTO' && u9.d.evento?.uuid === uSg && u9.d.eventos?.every((e) => typeof e.uuid === 'string'), JSON.stringify(u9.d?.evento));
  const uC = uuid();
  const cinco = await Promise.all(Array.from({ length: 5 }, () => detectar({ uuid: uC, id_cliente: undefined, planta_id: plC })));
  verifica('5 envíos simultáneos con el mismo uuid → 1 fila y el mismo evento en las 5 respuestas', +(await q('select count(*) c from fito_afectaciones where uuid=$1', [uC]))[0].c === 1 && new Set(cinco.map((d) => d.d?.evento?.id)).size === 1, cinco.map((d) => d.s).join(','));

  log(`\nResultado: ${ok} correctas, ${fallos} fallidas`);
  if (salida) fs.writeFileSync(salida, lineas.join('\n') + '\n');
  await db.end();
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
