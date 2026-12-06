/**
 * Batería de validación de TODOS los campos de entrada del backend de Sanidad (certificación final, Fase 3).
 * Mismo entorno que la suite de contrato (copia desechable + login y ERP simulados). ESCRIBE en la BD de prueba.
 * Uso:  DB_PASSWORD=... DB_NAME=<copia> node scripts/prueba-validaciones.js [--salida archivo.md]
 * Cada caso: valor enviado → esperado (ok = 2xx, o un código) → obtenido, y el mensaje. Sale con 1 si algo no cuadra.
 */
const { Client } = require('pg');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:3007/api/v1';
const salida = process.argv.includes('--salida') ? process.argv[process.argv.indexOf('--salida') + 1] : null;
const EST = 'Bearer u12', DOC = 'Bearer u3';
const lineas = [];
const log = (s) => { console.log(s); lineas.push(s); };
let ok = 0, fallos = 0;
const fallidos = [];
const MSG_INGLES = /\b(must|should|is not|has failed|elements|property|Cannot|Unexpected|Validation failed)\b/;

async function api(method, path, tok, body, crudo) {
  const r = await fetch(BASE + path, { method, headers: { authorization: tok, 'content-type': 'application/json' }, body: crudo ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const t = await r.text();
  let d = null; try { d = JSON.parse(t); } catch {}
  return { s: r.status, d, t };
}
const uuid = () => crypto.randomUUID();
const dias = (n) => new Date(Date.now() - n * 86400e3).toISOString();
const msg = (r) => (Array.isArray(r.d?.message) ? r.d.message.join(' · ') : String(r.d?.message ?? '')).slice(0, 110);

/** Ejecuta los casos de un campo y anota la tabla. `esperado`: 'ok' | número de estado. */
async function campo(titulo, casos, enviar) {
  log(`\n### ${titulo}\n\n| Caso | Esperado | Obtenido | Mensaje |\n|---|---|---|---|`);
  for (const [desc, valor, esperado, comprobar] of casos) {
    const r = await enviar(valor);
    const bien = esperado === 'ok' ? r.s >= 200 && r.s < 300 : r.s === esperado;
    const enEspanol = r.s < 400 || !MSG_INGLES.test(msg(r));
    let extra = true, nota = '';
    if (bien && comprobar) { const c = await comprobar(r); extra = c === true; if (c !== true) nota = ` (${c})`; }
    const pasa = bien && enEspanol && extra;
    if (pasa) ok++; else { fallos++; fallidos.push(`${titulo} › ${desc}: esperado ${esperado}, obtenido ${r.s} ${msg(r)}${enEspanol ? '' : ' [mensaje en inglés]'}${nota}`); }
    log(`| ${desc} | ${esperado} | ${r.s}${pasa ? '' : ' ✘'} | ${r.s >= 400 ? msg(r).replace(/\|/g, '/') : ''}${nota} |`);
  }
}

(async () => {
  const db = new Client({ host: process.env.DB_HOST || 'localhost', user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  await db.connect();
  if (!/tmp|cierre/.test(process.env.DB_NAME || '')) { console.error('Solo contra una copia desechable'); process.exit(2); }
  const q = async (s, p) => (await db.query(s, p)).rows;
  const [{ id: ant }] = await q("select id from fito_catalogo where codigo='ANTRACNOSIS'");
  const [{ id: cobre }] = await q("select id from fito_catalogo where codigo='COBRE'");
  const plantas = (await q('select id from plantas where lote_id = 1 order by id')).map((x) => x.id);
  let pi = 0;
  const planta = () => plantas[pi++ % plantas.length];
  const guardado = async (r) => (await q('select * from fito_afectaciones where id = (select max(id) from fito_afectaciones where id_cliente is not null)'))[0];

  const det = (extra) => ({ planta_id: planta(), catalogo_id: ant, severidad: 'LEVE', fecha: dias(0.01), id_cliente: uuid(), ...extra });
  const conCampo = (base, k, v) => { const b = { ...base }; if (v === '__falta__') delete b[k]; else b[k] = v; return b; };
  const postDet = (k) => (v) => api('POST', '/fitosanitario/afectaciones', EST, conCampo(det(), k, v));
  // Afectación abierta para tratamientos y seguimientos.
  const nuevaAfectacion = async () => (await api('POST', '/fitosanitario/afectaciones', EST, det({ fecha: dias(2) }))).d.id;
  const afTrat = await nuevaAfectacion();
  const trat = () => ({ tarea_id: 56, insumo_id: 4, dosis: 1.5, dosis_unidad: 'L', fecha: dias(0.01), id_cliente: uuid() });
  const postTrat = (k) => (v) => api('POST', `/fitosanitario/afectaciones/${afTrat}/tratamientos`, EST, conCampo(trat(), k, v));
  const afSeg = await nuevaAfectacion();
  // DEF-23: un seguimiento que no sea DESCARTADA exige un tratamiento previo.
  await api('POST', `/fitosanitario/afectaciones/${afSeg}/tratamientos`, EST, trat());
  const seg = () => ({ tarea_id: 39, resultado: 'MEJORO', fecha: dias(0.01), id_cliente: uuid() });
  const postSeg = (k) => (v) => api('POST', `/fitosanitario/afectaciones/${afSeg}/seguimientos`, EST, conCampo(seg(), k, v));

  log('# Batería de validaciones (generado por scripts/prueba-validaciones.js)');
  log(`\nFecha de la corrida: ${new Date().toISOString()}. «✘» = no dio lo esperado.`);

  // ── Detección ──
  const fechas = [
    ['falta', '__falta__', 400], ['vacía', '', 400], ['solo espacios', '   ', 400], ['texto', 'ayer', 400],
    ['hoy', dias(0.01), 'ok'], ['hace 365 días', dias(365), 'ok'], ['hace 367 días', dias(367), 400], ['año 1900', '1900-01-01T12:00:00Z', 400],
    ['mañana (+2 días)', new Date(Date.now() + 2 * 86400e3).toISOString(), 400], ['29/02/2028 (futuro)', '2028-02-29T12:00:00Z', 400],
    ['29/02/2026 (no existe)', '2026-02-29T12:00:00Z', 400], ['30/02 (imposible)', '2026-02-30T10:00:00Z', 400],
    ['formato dd/mm/aaaa', '23/11/2026', 400], ['solo la fecha, sin hora', new Date().toISOString().slice(0, 10), 'ok'],
    ['con zona -05:00', new Date(Date.now() - 3600e3).toISOString().replace('Z', '').slice(0, 19) + '-05:00', 400 /* hora local +5h = futuro? se fija abajo */],
    ['número', 20261123, 400], ['lista', ['2026-11-23'], 400],
  ];
  // «con zona -05:00»: la hora UTC de hace 1 h escrita como hora de Ecuador queda 4 h en el futuro: dentro del margen de 24 h.
  fechas[14][2] = 'ok';
  await campo('Detección › fecha', fechas, postDet('fecha'));

  const ids = (k, extraOk = []) => [
    ['falta', '__falta__', k === 'tarea_id' ? 'ok' : 400], ['null', null, k === 'tarea_id' ? 'ok' : 400], ['vacío ""', '', 400], ['texto "abc"', 'abc', 400], ['número como texto "5"', '5', 400],
    ['true', true, 400], ['0', 0, 400], ['negativo', -1, 400], ['decimal 1.5', 1.5, 400], ['notación científica 1e3', '1e3', 400],
    ['enorme 2^31', 2147483648, 400], ['enorme 1e20', 1e20, 400], ['inexistente 999999', 999999, 400], ...extraOk,
  ];
  await campo('Detección › planta_id', ids('planta_id', [['planta válida', plantas[3], 'ok']]), postDet('planta_id'));
  await campo('Detección › catalogo_id', ids('catalogo_id', [['ficha de tratamiento (no sirve)', cobre, 400], ['ficha válida', ant, 'ok']]), postDet('catalogo_id'));
  await campo('Detección › tarea_id', ids('tarea_id', [['labor propia del lote', 39, 'ok'], ['labor de otro usuario', 4, 400]]), postDet('tarea_id'));
  await campo('Detección › severidad', [
    ['falta', '__falta__', 400], ['vacía', '', 400], ['minúsculas', 'leve', 400], ['ALTA (no existe)', 'ALTA', 400], ['con espacios', ' LEVE ', 400],
    ['número', 1, 400], ['LEVE', 'LEVE', 'ok'], ['MODERADA', 'MODERADA', 'ok'], ['SEVERA', 'SEVERA', 'ok'],
  ], postDet('severidad'));
  const largo = (n) => 'a'.repeat(n);
  await campo('Detección › observacion', [
    ['falta', '__falta__', 'ok'], ['vacía → se guarda sin observación', '', 'ok', async () => ((await guardado()).observacion === null ? true : 'se guardó texto vacío')],
    ['solo espacios → sin observación', '    ', 'ok', async () => ((await guardado()).observacion === null ? true : 'se guardó')],
    ['solo saltos de línea', '\n\n\r\n', 'ok', async () => ((await guardado()).observacion === null ? true : 'se guardó')],
    ['solo invisibles (zero-width)', '\u200B\u200B\uFEFF', 'ok', async () => ((await guardado()).observacion === null ? true : 'se guardó')],
    ['espacios alrededor se recortan', '  hojas manchadas  ', 'ok', async () => ((await guardado()).observacion === 'hojas manchadas' ? true : 'no se recortó')],
    ['1 carácter', 'x', 'ok'], ['1000 (máximo)', largo(1000), 'ok'], ['1001', largo(1001), 400], ['100 000', largo(100000), 400],
    ['emojis, tildes, ñ', 'Hojas con manchas 🍂 en el árbol pequeño, año húmedo', 'ok', async () => ((await guardado()).observacion.includes('🍂 en el árbol') ? true : 'cambió el texto')],
    ['comillas', `Dijo "no" y 'sí'`, 'ok', async () => ((await guardado()).observacion === `Dijo "no" y 'sí'` ? true : 'cambió')],
    ['<script>', '<script>alert(1)</script>', 'ok', async () => ((await guardado()).observacion === '<script>alert(1)</script>' ? true : 'cambió')],
    ['carácter de control \\u0007', 'a\u0007b', 'ok', async () => ((await guardado()).observacion === 'ab' ? true : 'no se quitó')],
    ['número', 123, 400], ['lista', ['a'], 400], ['objeto', { a: 1 }, 400],
  ], postDet('observacion'));
  await campo('Detección › id_cliente', [
    ['falta', '__falta__', 'ok'], ['no es uuid', 'abc', 400], ['vacío', '', 400], ['número', 5, 400], ['uuid válido', uuid(), 'ok'],
  ], postDet('id_cliente'));
  const dup = det();
  const r1 = await api('POST', '/fitosanitario/afectaciones', EST, dup);
  await campo('Detección › reenvío y cuerpo', [
    ['mismo id_cliente dos veces → no duplica', null, 'ok', async (r) => (r.d?.duplicado === true && r.d?.id === r1.d?.id ? true : 'duplicó')],
  ], () => api('POST', '/fitosanitario/afectaciones', EST, dup));
  await campo('Detección › petición mal formada', [
    ['sin cuerpo', undefined, 400], ['JSON mal formado', '{"planta_id": 1,', 400], ['cuerpo vacío {}', '{}', 400], ['cuerpo lista []', '[]', 400],
    ['campo de más (registrado_por)', JSON.stringify({ ...det(), registrado_por: 3 }), 400], ['campo de más (estado)', JSON.stringify({ ...det(), estado: 'VALIDADO' }), 400],
    ['mismo campo dos veces (gana el último, JSON estándar)', `{"planta_id":${plantas[1]},"catalogo_id":${ant},"severidad":"ALTA","severidad":"LEVE","fecha":"${dias(0.01)}"}`, 'ok'],
    ['texto plano', 'hola', 400],
  ], (v) => api('POST', '/fitosanitario/afectaciones', EST, undefined, v));

  // ── Tratamiento ──
  await campo('Tratamiento › dosis', [
    ['falta', '__falta__', 400], ['null', null, 400], ['texto', 'mucho', 400], ['número como texto "2"', '2', 400], ['true', true, 400],
    ['0', 0, 400], ['negativo', -1, 400], ['mínimo 0.01', 0.01, 'ok'], ['3 decimales 0.001', 0.001, 400], ['2 decimales 1.25', 1.25, 'ok'],
    ['máximo 99999999', 99999999, 'ok'], ['uno más 100000000', 100000000, 400], ['notación científica 1e2 (número JSON = 100)', 1e2, 'ok'],
    ['enorme 1e300', 1e300, 400],
  ], postTrat('dosis'));
  await campo('Tratamiento › dosis_unidad', [
    ['falta', '__falta__', 400], ['vacía', '', 400], ['solo espacios (INC-08)', '   ', 400], ['solo invisibles', '\u200B', 400],
    ['1 carácter', 'L', 'ok'], ['espacios alrededor se recortan', '  ml  ', 'ok', async () => ((await guardado()).dosis_unidad === 'ml' ? true : 'no se recortó')],
    ['20 (máximo)', largo(20), 'ok'], ['21', largo(21), 400], ['20 con emojis', '🧪'.repeat(20), 'ok'], ['número', 5, 400],
  ], postTrat('dosis_unidad'));
  await campo('Tratamiento › insumo_id', ids('insumo_id', [['insumo válido', 4, 'ok']]).filter((c) => c[0] !== 'falta' && c[0] !== 'null').concat([['falta', '__falta__', 400]]), postTrat('insumo_id'));
  await campo('Tratamiento › tarea_id', [['falta', '__falta__', 400], ['texto', 'x', 400], ['0', 0, 400], ['de otro usuario', 4, 400], ['inexistente', 999999, 400], ['válida', 56, 'ok']], postTrat('tarea_id'));
  await campo('Tratamiento › catalogo_id', [['falta (opcional)', '__falta__', 'ok'], ['enfermedad (no sirve)', ant, 400], ['tratamiento', cobre, 'ok'], ['0', 0, 400]], postTrat('catalogo_id'));
  await campo('Tratamiento › fecha', [
    ['anterior a la detección', dias(5), 400], ['el mismo día de la detección', dias(2), 'ok'], ['futuro', new Date(Date.now() + 3 * 86400e3).toISOString(), 400], ['1900', '1900-01-01T00:00:00Z', 400],
  ], postTrat('fecha'));
  await campo('Tratamiento › afectación (ruta)', [
    ['id con letras', 'abc', 400], ['0', '0', 404], ['negativo', '-3', 404], ['inexistente', '99999999', 404], ['enorme', '99999999999', 400],
  ], (v) => api('POST', `/fitosanitario/afectaciones/${v}/tratamientos`, EST, trat()));

  // ── Seguimiento ──
  await campo('Seguimiento › resultado', [
    ['falta', '__falta__', 400], ['vacío', '', 400], ['minúsculas', 'mejoro', 400], ['inventado', 'CURADA', 400], ['MEJORO', 'MEJORO', 'ok'], ['SIN_CAMBIOS', 'SIN_CAMBIOS', 'ok'], ['EMPEORO', 'EMPEORO', 'ok'],
  ], postSeg('resultado'));
  await campo('Seguimiento › severidad (opcional)', [['falta', '__falta__', 'ok'], ['inválida', 'GRAVE', 400], ['SEVERA', 'SEVERA', 'ok']], postSeg('severidad'));
  await campo('Seguimiento › observacion', [['solo espacios', '   ', 'ok'], ['1001', largo(1001), 400]], postSeg('observacion'));

  // ── Validar / anular ──
  const evento = async () => (await api('POST', '/fitosanitario/afectaciones', EST, det())).d.id;
  await campo('Validar/anular › cuerpo', [
    ['estado inventado', { estado: 'BORRADO' }, 400], ['anular sin motivo', { estado: 'ANULADO' }, 400], ['anular con motivo de espacios', { estado: 'ANULADO', motivo: '   ' }, 400],
    ['motivo de 501', { estado: 'ANULADO', motivo: largo(501) }, 400], ['anular con motivo', { estado: 'ANULADO', motivo: 'registro duplicado' }, 'ok'],
    ['validar', { estado: 'VALIDADO' }, 'ok'], ['campo de más', { estado: 'VALIDADO', usuario: 1 }, 400],
  ], async (b) => api('PATCH', `/fitosanitario/eventos/${await evento()}/estado`, DOC, b));
  const ev2 = await evento();
  await campo('Validar/anular › repetir', [
    ['validar dos veces → 409', null, 409],
  ], async () => { await api('PATCH', `/fitosanitario/eventos/${ev2}/estado`, DOC, { estado: 'VALIDADO' }); return api('PATCH', `/fitosanitario/eventos/${ev2}/estado`, DOC, { estado: 'VALIDADO' }); });

  // ── Filtros de las consultas ──
  await campo('Consultas › parámetros de la URL', [
    ['planta_id=abc', '/fitosanitario/afectaciones?planta_id=abc', 400], ['planta_id=0', '/fitosanitario/afectaciones?planta_id=0', 400], ['planta_id=-1', '/fitosanitario/afectaciones?planta_id=-1', 400],
    ['lote_id=1.5', '/fitosanitario/afectaciones?lote_id=1.5', 400], ['lote_id vacío (sin filtro)', '/fitosanitario/afectaciones?lote_id=', 'ok'], ['estado=CERRADA', '/fitosanitario/afectaciones?estado=CERRADA', 400],
    ['estado=abierta (minúsculas, se acepta)', '/fitosanitario/afectaciones?estado=abierta', 'ok'], ['tipo=HONGO', '/fitosanitario/afectaciones?tipo=HONGO', 400], ['limite=abc', '/fitosanitario/afectaciones?limite=abc', 400],
    ['limite=100000 (se acota a 500)', '/fitosanitario/afectaciones?limite=100000', 'ok'], ['resumen lote_id=x', '/fitosanitario/resumen?lote_id=x', 400],
    ['abiertas planta_id=1e3', '/fitosanitario/afectaciones-abiertas?planta_id=1e3', 400], ['catálogo tipo=HONGO', '/fitosanitario/catalogo?tipo=HONGO', 400],
    ['catálogo limite=-5', '/catalogo/plagas?limite=-5', 400], ['catálogo q de 201', `/catalogo/plagas?q=${largo(201)}`, 400], ['catálogo q con tildes y ñ', `/catalogo/plagas?q=${encodeURIComponent('cóchinilla ñ')}`, 'ok'],
    ['contexto limite=abc', '/fitosanitario/lotes/1/contexto?limite=abc', 400], ['contexto lote inexistente', '/fitosanitario/lotes/999999/contexto', 404],
  ], (ruta) => api('GET', ruta, EST));

  // ── Catálogo (docente) ──
  let nf = 0;
  const ficha = (extra) => ({ nombreComun: `Ficha de prueba ${Date.now()}-${nf++}`, ...extra });
  const postFicha = (k) => (v) => api('POST', '/catalogo/tratamientos', DOC, conCampo(ficha(), k, v));
  await campo('Catálogo › nombreComun', [
    ['falta', '__falta__', 400], ['vacío', '', 400], ['solo espacios', '    ', 400], ['solo invisibles', '\u200B\u200B', 400], ['2 caracteres (app pide 3)', 'ab', 400],
    ['3 caracteres', `x${nf++}z`, 'ok'], ['200 (máximo)', `${Date.now()}`.padEnd(200, 'n'), 'ok'], ['201', largo(201), 400], ['número', 12, 400], ['emojis y ñ', `Cañería 🐛 ${nf++}`, 'ok'],
  ], postFicha('nombreComun'));
  await campo('Catálogo › listas (síntomas, relacionados)', [
    ['síntomas vacía', { sintomas: [] }, 'ok'], ['síntomas con repetidos (se unifican)', { sintomas: ['a', 'a', ' a '] }, 'ok'], ['síntomas con null', { sintomas: ['a', null] }, 400],
    ['síntomas 61 elementos', { sintomas: Array.from({ length: 61 }, (_, i) => `s${i}`) }, 400], ['síntoma de 501', { sintomas: [largo(501)] }, 400],
    ['relacionados con texto', { relacionados: ['x'] }, 400], ['relacionados inexistente', { relacionados: [999999] }, 400], ['relacionados 0', { relacionados: [0] }, 400],
    ['relacionados repetidos (se unifican)', { relacionados: [ant, ant] }, 'ok'], ['insumoId texto', { insumoId: 'x' }, 400], ['insumoId inexistente', { insumoId: 999999 }, 400],
    ['imagenUrl javascript:', { imagenUrl: 'javascript:alert(1)' }, 400], ['imagenUrl https', { imagenUrl: 'https://ejemplo.org/a.jpg' }, 'ok'], ['estado inventado', { estado: 'X' }, 400],
  ], (extra) => api('POST', '/catalogo/tratamientos', DOC, ficha(extra)));
  const [{ id: fid }] = await q("select id from fito_catalogo where tipo='TRATAMIENTO' order by id desc limit 1");
  await campo('Catálogo › editar', [
    ['cambiar el código', { codigo: 'OTRO_CODIGO' }, 400], ['nombre en blanco', { nombreComun: '  ' }, 400], ['descripción vacía (borra el dato)', { descripcion: '' }, 'ok'], ['descripción 4001', { descripcion: largo(4001) }, 400],
  ], (b) => api('PATCH', `/catalogo/tratamientos/${fid}`, DOC, b));

  // ── Chatbot ──
  let usuarioChat = 30;
  await campo('Chatbot › mensaje', [
    ['falta', '__falta__', 400], ['vacío', '', 400], ['1000 (máximo)', 'a'.repeat(1000), 'ok'], ['1001', 'a'.repeat(1001), 400], ['número', 5, 400],
    ['solo espacios (responde pidiendo reformular)', '    ', 'ok'], ['emoji solo', '🍃', 'ok'], ['<script>', '<script>alert(1)</script>', 'ok'],
    ['lote_id texto', 'LOTE', 400], ['historial de 41 turnos', 'HIST', 400],
  ], (v) => {
    const body = v === 'LOTE' ? { mensaje: 'hola', lote_id: 'uno' } : v === 'HIST' ? { mensaje: 'hola', historial: Array.from({ length: 41 }, () => ({ rol: 'usuario', texto: 'x' })) } : conCampo({ mensaje: 'hola' }, 'mensaje', v);
    return api('POST', '/chatbot/preguntas', `Bearer u${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13][usuarioChat++ % 13]}`, body);
  });

  log(`\n## Resultado: ${ok} correctas, ${fallos} distintas de lo esperado`);
  if (fallidos.length) { log('\nDistintas de lo esperado:'); for (const f of fallidos) log(`- ${f}`); }
  if (salida) fs.writeFileSync(salida, lineas.join('\n') + '\n');
  await db.end();
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
