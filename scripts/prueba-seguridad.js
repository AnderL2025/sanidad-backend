/**
 * Pruebas de seguridad del backend de Sanidad (certificación final, Fase 2).
 * Requiere el mismo entorno que la suite de contrato: COPIA DESECHABLE de guanabana_prueba, scripts/mock-servicios.js
 * (login simulado en 3101), scripts/erp-simulado.js (3106) y el backend en BASE (3010). ESCRIBE en la BD de prueba.
 *
 * Tokens del login simulado: u<id> = usuario real de la copia; "nada" = autenticado sin permisos de Sanidad;
 * "boom" = login caído. Uso:  DB_PASSWORD=... DB_NAME=<copia> node scripts/prueba-seguridad.js [--salida archivo.md]
 * Sale con código 1 si algo no da lo esperado.
 */
const { Client } = require('pg');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:3010/api/v1';
const salida = process.argv.includes('--salida') ? process.argv[process.argv.indexOf('--salida') + 1] : null;

const ROLES = {
  'sin token': null,
  'token inválido': 'u9999',
  'sin permisos Sanidad': 'nada',
  'Alimentos (solo FITO_CONSULTAR)': 'u14',
  'estudiante (FITO_REGISTRAR)': 'u12',
  docente: 'u3',
  administrador: 'u1',
};
const filas = [];
let ok = 0, fallos = 0;
const lineas = [];
const log = (s) => { console.log(s); lineas.push(s); };

async function api(method, path, tok, body, extra = {}) {
  const headers = { 'content-type': 'application/json', ...(tok ? { authorization: tok.startsWith('Bearer') || tok.startsWith('Basic') ? tok : `Bearer ${tok}` } : {}), ...extra };
  const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const texto = await r.text();
  let d = null; try { d = JSON.parse(texto); } catch {}
  return { s: r.status, d, texto, h: r.headers };
}
function verifica(nombre, cond, detalle = '') {
  if (cond) { ok++; log(`  ✔ ${nombre}`); } else { fallos++; log(`  ✘ ${nombre} ${detalle}`); }
}
const uuid = () => crypto.randomUUID();
const ahora = () => new Date().toISOString();

(async () => {
  const db = new Client({ host: process.env.DB_HOST || 'localhost', user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: process.env.DB_NAME });
  await db.connect();
  const q = async (s, p) => (await db.query(s, p)).rows;
  if (!/tmp|prueba_tmp|cierre/.test(process.env.DB_NAME || '')) { console.error('Solo contra una copia desechable (DB_NAME con tmp/cierre)'); process.exit(2); }
  const [{ id: antracnosis }] = await q("select id from fito_catalogo where codigo='ANTRACNOSIS'");
  // Planta del lote 1 para las detecciones de la matriz.
  const [{ id: planta }] = await q("select id from plantas where lote_id = 1 order by id offset 5 limit 1");
  const det = (extra = {}) => ({ planta_id: planta, catalogo_id: antracnosis, severidad: 'LEVE', fecha: ahora(), id_cliente: uuid(), ...extra });

  // ───────────── 1. Matriz de autorización ─────────────
  log('\n## 1. Matriz de autorización (endpoint × rol)');
  // Recursos que la matriz modifica: se crean antes con el docente.
  const base = await api('POST', '/fitosanitario/afectaciones', 'u3', det({ observacion: 'matriz' }));
  const eventoId = base.d?.id;
  let fichaN = 0;
  const nuevaFicha = async () => (await api('POST', '/catalogo/tratamientos', 'u3', { nombreComun: `Prueba seguridad ${Date.now()}-${fichaN++}` })).d?.id;

  const E = { anon: 401, inval: 401 };
  const lectura = { ...E, nada: 403, alim: 200, est: 200, doc: 200, adm: 200 };
  const sesionSola = { ...E, nada: 200, alim: 200, est: 200, doc: 200, adm: 200 };
  const registro = { ...E, nada: 403, alim: 403, est: 201, doc: 201, adm: 201 };
  const validar = { ...E, nada: 403, alim: 403, est: 403, doc: 200, adm: 200 };
  const editarCat = (ok) => ({ ...E, nada: 403, alim: 403, est: 403, doc: ok, adm: ok });
  const clave = ['anon', 'inval', 'nada', 'alim', 'est', 'doc', 'adm'];
  const endpoints = [
    ['GET', '/health', null, { anon: 200, inval: 200, nada: 200, alim: 200, est: 200, doc: 200, adm: 200 }],
    ['GET', '/fitosanitario/catalogo?tipo=PLAGA', null, lectura],
    ['GET', '/fitosanitario/afectaciones?lote_id=1', null, lectura],
    ['GET', '/fitosanitario/resumen?lote_id=1', null, lectura],
    ['GET', '/fitosanitario/afectaciones-abiertas', null, lectura],
    ['GET', () => `/fitosanitario/afectaciones/${eventoId}`, null, lectura],
    ['GET', '/fitosanitario/lotes/1/contexto', null, lectura],
    ['GET', '/modo-prueba/lotes', null, lectura],
    ['GET', '/modo-prueba/lotes/1/plantas', null, lectura],
    ['GET', '/catalogo/enfermedades', null, sesionSola],
    ['GET', `/catalogo/enfermedades/${antracnosis}`, null, sesionSola],
    ['GET', `/catalogo/enfermedades/${antracnosis}/tratamientos`, null, sesionSola],
    ['POST', '/fitosanitario/afectaciones', () => det(), registro],
    ['POST', () => `/fitosanitario/afectaciones/${eventoId}/seguimientos`, () => ({ tarea_id: 999999, resultado: 'MEJORO', fecha: ahora() }), { ...registro, est: 400, doc: 400, adm: 400 }],
    ['PATCH', '/fitosanitario/eventos/EVT/estado', () => ({ estado: 'VALIDADO' }), validar],
    ['POST', '/catalogo/tratamientos', () => ({ nombreComun: `Prueba seguridad ${Date.now()}-${fichaN++}` }), editarCat(201)],
    ['PATCH', '/catalogo/tratamientos/FICHA', () => ({ descripcion: 'editada en la matriz' }), editarCat(200)],
    ['DELETE', '/catalogo/tratamientos/FICHA', null, editarCat(200)],
    ['POST', '/chatbot/preguntas', () => ({ mensaje: '¿Qué es la antracnosis?' }), { ...lectura }],
    ['GET', '/chatbot/sugerencias', null, lectura],
    ['GET', '/chatbot/avisos', null, lectura],
    ['POST', '/chatbot/reindexar', null, { ...E, nada: 403, alim: 403, est: 403, doc: 200, adm: 200 }],
  ];
  for (const [m, ruta0, cuerpo, esperado] of endpoints) {
    const fila = { endpoint: '', celdas: [] };
    for (const [i, nombre] of Object.keys(ROLES).entries()) {
      let ruta = typeof ruta0 === 'function' ? ruta0() : ruta0;
      if (ruta.includes('EVT')) {
        // Un evento nuevo por rol: así validar dos veces no da 409 en vez del código que se busca.
        const d = await api('POST', '/fitosanitario/afectaciones', 'u3', det());
        ruta = ruta.replace('EVT', d.d?.id);
      }
      if (ruta.includes('FICHA')) ruta = ruta.replace('FICHA', await nuevaFicha());
      fila.endpoint = `${m} ${ruta0 instanceof Function ? ruta0().replace(/\d+/g, ':id') : ruta.replace(/\/\d+(?=\/|$)/g, '/:id')}`;
      const r = await api(m, ruta, ROLES[nombre], typeof cuerpo === 'function' ? cuerpo() : undefined);
      const esp = esperado[clave[i]];
      fila.celdas.push(`${esp}/${r.s}${esp === r.s ? '' : ' ✘'}`);
      if (esp === r.s) ok++; else { fallos++; log(`  ✘ ${m} ${ruta} como ${nombre}: esperado ${esp}, obtenido ${r.s} ${JSON.stringify(r.d?.message ?? '')}`); }
    }
    filas.push(fila);
  }
  log(`\n| Endpoint | ${Object.keys(ROLES).join(' | ')} |\n|---|${Object.keys(ROLES).map(() => '---').join('|')}|`);
  for (const f of filas) log(`| ${f.endpoint} | ${f.celdas.join(' | ')} |`);
  log('\nCelda = esperado/obtenido. Las rutas de catálogo de lectura solo exigen sesión: el catálogo es conocimiento público de la granja.');

  // ───────────── 2. Recursos ajenos (cambiar el identificador) ─────────────
  log('\n## 2. Recursos ajenos');
  const t56 = await api('POST', `/fitosanitario/afectaciones/${eventoId}/tratamientos`, 'u4', { tarea_id: 56, insumo_id: 4, dosis: 1, dosis_unidad: 'L', fecha: ahora() });
  verifica('un estudiante no puede usar la labor 56 de estudiante9 (400 «no existe o no es tuya»)', t56.s === 400 && /no es tuya/.test(JSON.stringify(t56.d)), `${t56.s} ${t56.texto}`);
  const [{ id: tareaOtroLote }] = await q('select id from tareas where usuario_id = 12 and lote_id <> 1 limit 1');
  const otroLote = await api('POST', '/fitosanitario/afectaciones', 'u12', det({ tarea_id: tareaOtroLote }));
  verifica('una labor propia de otro lote no sirve para una planta del lote 1 (400)', otroLote.s === 400, `${otroLote.s}`);
  const suplanta = await api('POST', '/fitosanitario/afectaciones', 'u12', { ...det(), registrado_por: 3 });
  verifica('registrado_por enviado por el cliente se rechaza (400), la identidad sale de la sesión', suplanta.s === 400);
  const ajenoAnular = await api('PATCH', `/fitosanitario/eventos/${eventoId}/estado`, 'u12', { estado: 'ANULADO', motivo: 'no es mío' });
  verifica('un estudiante no puede anular el registro de otro (403)', ajenoAnular.s === 403);
  const noExiste = await api('GET', '/fitosanitario/afectaciones/99999999', 'u12');
  verifica('detalle de una afectación inexistente → 404 sin datos', noExiste.s === 404 && !noExiste.d?.eventos);
  const idLetras = await api('GET', '/fitosanitario/afectaciones/abc', 'u12');
  verifica('id con letras → 400 en español', idLetras.s === 400 && /entero/.test(JSON.stringify(idLetras.d)), idLetras.texto);
  const idNeg = await api('POST', '/fitosanitario/afectaciones/-1/seguimientos', 'u12', { tarea_id: 39, resultado: 'MEJORO', fecha: ahora() });
  verifica('afectación -1 → 404', idNeg.s === 404, `${idNeg.s}`);
  log('  · Diseño: la bitácora es de toda la granja; cualquier usuario con permiso de consulta lee todos los lotes. No hay datos por usuario que ocultar.');

  // ───────────── 3. Sesión ─────────────
  log('\n## 3. Sesión');
  const ses = {
    'sin token': null,
    'token inexistente': 'u9999',
    'token manipulado (JWT con la firma cambiada)': 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjEyfQ.firmaFalsa',
    'token de otro módulo (no lo reconoce el login)': 'tok-postcosecha-123',
    'esquema Basic en vez de Bearer': 'Basic dTEyOnh4',
    'Bearer vacío': 'Bearer ',
  };
  const mensajes = new Set();
  for (const [n, t] of Object.entries(ses)) {
    const r = await api('GET', '/fitosanitario/afectaciones-abiertas', t);
    verifica(`${n} → 401`, r.s === 401, `${r.s}`);
    mensajes.add(r.s);
  }
  verifica('todos los rechazos de sesión dan el mismo código', mensajes.size === 1);
  const caido = await api('GET', '/fitosanitario/afectaciones-abiertas', 'boom');
  verifica('login caído → 503 (no deja pasar)', caido.s === 503);
  log('  · Token expirado: lo decide el login real (/auth/me responde 401); aquí equivale a «token inexistente».');

  // ───────────── 4. Inyección ─────────────
  log('\n## 4. Inyección');
  const malicioso = ["' OR 1=1 --", "'; DROP TABLE fito_afectaciones; --", 'Robert"); --', "x' UNION SELECT correo FROM usuarios --"];
  for (const txt of malicioso) {
    const r = await api('POST', '/fitosanitario/afectaciones', 'u12', det({ observacion: txt }));
    const guardado = r.d?.id ? (await q('select observacion from fito_afectaciones where id = $1', [r.d.id]))[0]?.observacion : null;
    verifica(`observación ${JSON.stringify(txt)} se guarda literal`, r.s === 201 && guardado === txt, `${r.s} ${guardado}`);
  }
  const cat = await api('GET', `/catalogo/enfermedades?q=${encodeURIComponent("' OR 1=1 --")}`, 'u12');
  verifica('búsqueda del catálogo con «\' OR 1=1 --» → lista vacía, no todo', cat.s === 200 && Array.isArray(cat.d) && cat.d.length === 0, `${cat.s} ${cat.d?.length}`);
  const comodin = await api('GET', `/catalogo/enfermedades?q=${encodeURIComponent('%')}`, 'u12');
  verifica('«%» se busca literal (no comodín)', comodin.s === 200 && comodin.d.length === 0, `${comodin.d?.length}`);
  const est = await api('GET', `/fitosanitario/afectaciones?estado=${encodeURIComponent("ABIERTA') OR 1=1 --")}`, 'u12');
  verifica('filtro de estado inyectado → 400 (valor no permitido), sin ejecutar nada', est.s === 400, `${est.s}`);
  const lim = await api('GET', `/fitosanitario/afectaciones?limite=${encodeURIComponent('1; DELETE FROM fito_afectaciones')}`, 'u12');
  verifica('limite inyectado → 400 (debe ser entero)', lim.s === 400);
  const intacta = +(await q('select count(*) c from fito_afectaciones'))[0].c;
  verifica('la tabla sigue con sus filas', intacta > 0);

  // ───────────── 5. Fugas de información ─────────────
  log('\n## 5. Fugas de información en errores');
  const fugas = [];
  // Evento de una afectación anulada (antes: 500 del disparador, INC-09).
  const a = await api('POST', '/fitosanitario/afectaciones', 'u12', det({ tarea_id: undefined }));
  const t = await api('POST', `/fitosanitario/afectaciones/${a.d.id}/seguimientos`, 'u12', { tarea_id: 39, resultado: 'DESCARTADA', fecha: ahora() }); // DEF-23: sin tratamiento solo DESCARTADA
  const segId = t.d?.eventos?.find((e) => e.tipo_evento === 'SEGUIMIENTO')?.id;
  await api('PATCH', `/fitosanitario/eventos/${a.d.id}/estado`, 'u3', { estado: 'ANULADO', motivo: 'prueba INC-09' });
  const inc09 = await api('PATCH', `/fitosanitario/eventos/${segId}/estado`, 'u3', { estado: 'VALIDADO' });
  verifica('INC-09: validar el seguimiento de una afectación anulada → 409 con mensaje claro', inc09.s === 409 && /anulada/.test(inc09.d?.message), `${inc09.s} ${inc09.texto}`);
  fugas.push(inc09);
  const inc10 = await api('POST', '/fitosanitario/afectaciones', 'u14', det());
  verifica('INC-10: solo FITO_CONSULTAR no registra (403)', inc10.s === 403, `${inc10.s}`);
  // Permiso delegado (v13, 24/11): el mismo estudiante de Alimentos, con FITO_REGISTRAR delegado a él solo
  // (usuario_permisos, solo en esta copia desechable), sí registra. El backend no mira rol ni carrera.
  await q("insert into usuario_permisos (usuario_id, permiso_id) select 14, id from permisos where codigo = 'FITO_REGISTRAR' on conflict do nothing");
  const deleg = await api('POST', '/fitosanitario/afectaciones', 'u14', det());
  await q("delete from usuario_permisos where usuario_id = 14 and permiso_id = (select id from permisos where codigo = 'FITO_REGISTRAR')");
  verifica('delegación: estudiante de Alimentos con FITO_REGISTRAR delegado registra (201)', deleg.s === 201, `${deleg.s} ${deleg.texto?.slice(0, 120)}`);
  const sinDeleg = await api('POST', '/fitosanitario/afectaciones', 'u14', det());
  verifica('delegación retirada: vuelve a 403', sinDeleg.s === 403, `${sinDeleg.s}`);
  fugas.push(await api('POST', '/fitosanitario/afectaciones', 'u12', '{"planta_id": 1,'));
  fugas.push(await api('POST', '/fitosanitario/afectaciones', 'u12', det({ planta_id: 2147483648 })));
  fugas.push(await api('GET', '/no-existe/../../etc/passwd', 'u12'));
  fugas.push(await api('GET', '/fitosanitario/afectaciones/1e999', 'u12'));
  fugas.push(await api('POST', '/fitosanitario/afectaciones', 'u12', det({ fecha: '2026-02-30T10:00:00Z' })));
  fugas.push(await api('POST', '/fitosanitario/afectaciones', 'u12', 'x'.repeat(200_000)));
  const prohibido = /SELECT|INSERT|UPDATE|fito_afectaciones|v_fito|QueryFailed|constraint|stack|at \w+ \(|node_modules|C:\\|\/src\/|\.ts:\d|duplicate key|violates/i;
  for (const r of fugas) verifica(`respuesta ${r.s} sin SQL, tablas, rutas ni trazas: ${String(r.d?.message ?? r.texto).slice(0, 70)}`, !prohibido.test(r.texto), r.texto.slice(0, 200));
  const json = fugas[1];
  verifica('JSON mal formado → 400 en español', json.s === 400 && /JSON válido/.test(json.d?.message), json.texto);
  const grande = fugas[fugas.length - 1];
  verifica('cuerpo enorme → 413 en español', grande.s === 413 && /demasiado grande/.test(grande.d?.message), `${grande.s} ${grande.texto.slice(0, 80)}`);
  const h = (await api('GET', '/health')).h;
  verifica('sin cabecera X-Powered-By y con nosniff (helmet)', !h.get('x-powered-by') && h.get('x-content-type-options') === 'nosniff');

  // ───────────── 6. Límite de escrituras por usuario ─────────────
  log('\n## 6. Límite de peticiones en los endpoints que escriben');
  const LIM = +(process.env.LIMITE_ESCRITURAS_POR_MINUTO || 120);
  let primero429 = null;
  const inicio = Date.now();
  // Hasta LIM + 50: si las LIM peticiones tardan más de un minuto (PC lenta), la ventana se reinicia y el 429 llega después.
  for (let i = 1; i <= LIM + 50 && !primero429; i++) {
    const r = await api('POST', '/fitosanitario/afectaciones', 'u2', { planta_id: 'x' }); // inválida: no escribe nada
    if (r.s === 429) { primero429 = i; verifica('el 429 trae mensaje en español', /Demasiadas peticiones/.test(r.d?.message), r.texto); }
  }
  const ms = Date.now() - inicio;
  const exacto = primero429 === LIM + 1;
  const ventanaReiniciada = primero429 > LIM + 1 && ms > 55_000;
  verifica(`el usuario 2 recibe 429 al pasar de ${LIM} escrituras por minuto`, exacto || ventanaReiniciada, `primer 429 en la petición ${primero429}, ${ms} ms`);
  log(`    (primer 429 en la petición ${primero429}, ${Math.round(ms / 1000)} s${ventanaReiniciada ? '; la ventana de 60 s se reinició a mitad de la prueba' : ''})`);
  const otro = await api('POST', '/fitosanitario/afectaciones', 'u3', { planta_id: 'x' });
  verifica('otro usuario (misma IP) no queda bloqueado', otro.s === 400, `${otro.s}`);
  const lectura2 = await api('GET', '/fitosanitario/afectaciones-abiertas', 'u2');
  verifica('las lecturas del usuario bloqueado siguen funcionando', lectura2.s === 200);

  log(`\nResultado: ${ok} correctas, ${fallos} fallidas`);
  if (salida) fs.writeFileSync(salida, lineas.join('\n') + '\n');
  await db.end();
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
