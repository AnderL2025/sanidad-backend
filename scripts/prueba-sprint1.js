// Prueba de integración del Sprint 1 contra el backend en marcha.
// Uso: JWT_SECRET=<el de tu .env> node scripts/prueba-sprint1.js
// Requiere usuarios con id 1 (ADMIN), 2 (ESTUDIANTE), 3 (DOCENTE) y lotes/plantas de la BD base. Crea datos de prueba.
const jwt = require('jsonwebtoken');
const B = process.env.API || 'http://localhost:3000/api/v1';
const tok = (sub, rol) => jwt.sign({ sub, cedula: '1', correo: 'x@y.z', nombres: 'N', apellidos: 'A', rol }, process.env.JWT_SECRET, { expiresIn: '1h' });
const T = { admin: tok(1, 'ADMINISTRADOR'), doc: tok(3, 'DOCENTE'), est: tok(2, 'ESTUDIANTE') };
let ok = 0, fail = 0;
const call = async (m, p, t, b) => {
  const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined });
  let j; try { j = await r.json(); } catch { j = null; } return { s: r.status, j };
};
const chk = (n, c, x) => { c ? ok++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x).slice(0, 300))); };
(async () => {
  let r = await call('GET', '/catalogo/enfermedades'); chk('sin token -> 401', r.s === 401, r);
  r = await call('GET', '/catalogo/enfermedades', T.est); chk('estudiante lista enfermedades', r.s === 200 && r.j.length >= 7, r);
  const cod = r.j[0].codigo;
  r = await call('POST', '/catalogo/plagas', T.est, { nombreComun: 'X' }); chk('estudiante NO crea plaga (403)', r.s === 403, r);
  r = await call('POST', '/catalogo/plagas', T.doc, { nombreComun: 'Plaga prueba ' + Date.now(), sintomas: ['a'] }); chk('docente crea plaga', r.s === 201, r);
  const pid = r.j && r.j.id;
  r = await call('PATCH', '/catalogo/plagas/' + pid, T.doc, { nivelImportancia: 'Alto' }); chk('docente edita plaga', r.s === 200 && r.j.nivelImportancia === 'Alto', r);
  r = await call('POST', '/catalogo/tratamientos', T.admin, { nombreComun: 'Trat prueba ' + Date.now(), dosis: '2 ml/L', relacionados: [pid] }); chk('admin crea tratamiento', r.s === 201, r);
  r = await call('GET', `/catalogo/plagas/${pid}/tratamientos`, T.est); chk('tratamientos de la plaga', r.s === 200 && r.j.length === 1, r);
  r = await call('DELETE', '/catalogo/plagas/' + pid, T.doc); chk('docente desactiva plaga', r.s === 200, r);
  r = await call('GET', '/catalogo/plagas', T.est); chk('plaga inactiva no aparece', !r.j.some(x => x.id === pid), r);
  r = await call('POST', '/catalogo/plagas', T.doc, { nombreComun: '' }); chk('nombre vacío -> 400', r.s === 400, r);

  const base = { loteId: 1, plantaId: 1, enfermedadId: cod, fechaDeteccion: '2026-10-17', observacion: 'Manchas en hojas jóvenes' };
  r = await call('POST', '/afectaciones/enfermedades', T.est, { ...base, usuarioId: 999 }); chk('registrar afectación (estudiante)', r.s === 201 && r.j.data.usuarioId === 2, r);
  const rid = r.j && r.j.data && r.j.data.registroId;
  r = await call('POST', '/afectaciones/enfermedades', T.est, { ...base, plantaId: 3 }); chk('planta de otro lote -> 400', r.s === 400, r);
  r = await call('POST', '/afectaciones/enfermedades', T.est, { ...base, enfermedadId: 'inexistente' }); chk('enfermedad inexistente -> 400', r.s === 400, r);
  r = await call('POST', '/afectaciones/enfermedades', T.est, { ...base, fechaDeteccion: '2099-01-01' }); chk('fecha futura -> 400', r.s === 400, r);
  r = await call('POST', '/afectaciones/enfermedades', T.est, { ...base, fechaDeteccion: '17/10/2026' }); chk('fecha formato malo -> 400', r.s === 400, r);
  r = await call('POST', '/afectaciones/enfermedades', T.est, { ...base, observacion: 'ab' }); chk('observación corta -> 400', r.s === 400, r);
  r = await call('POST', '/afectaciones/enfermedades', T.est, { ...base, plantaId: 999 }); chk('planta inexistente -> 404', r.s === 404, r);
  r = await call('POST', '/afectaciones/enfermedades', tok(999, 'ESTUDIANTE'), base); chk('usuario inexistente -> 400', r.s === 400, r);
  r = await call('GET', '/plantas/1/enfermedades', T.est); chk('historial planta', r.s === 200 && r.j.some(x => x.registroId === rid), r);
  r = await call('GET', '/lotes/1/enfermedades', T.est); chk('historial lote', r.s === 200 && r.j.length >= 1, r);
  r = await call('GET', '/lotes/999/enfermedades', T.est); chk('lote inexistente -> 404', r.s === 404, r);
  console.log(`\n${ok} PASS / ${fail} FAIL`);
})();
(async () => {
  await new Promise(r => setTimeout(r, 2500));
  const e = (await call('GET', '/catalogo/enfermedades', T.est)).j[1].codigo;
  const estadoAntes = (await call('GET', '/lotes/2/plantas', T.est)).j.data.find(x => x.id === 3).estadoPlanta;
  const b = { loteId: 2, plantaId: 3, enfermedadId: e, fechaDeteccion: new Date(Date.now() - (1 + Math.floor(Math.random() * 360)) * 86400000).toISOString().slice(0, 10), observacion: 'Prueba offline ' + Date.now() };
  const a1 = await call('POST', '/afectaciones/enfermedades', T.est, b);
  const a2 = await call('POST', '/afectaciones/enfermedades', T.est, b);
  chk('1er envío crea', a1.s === 201 && !a1.j.duplicado, a1);
  chk('reenvío no duplica', a2.j && a2.j.duplicado === true && a2.j.data.registroId === a1.j.data.registroId, a2);
  const h = await call('GET', '/plantas/3/enfermedades', T.est);
  chk('solo 1 en historial', h.j.filter(x => x.observacion === b.observacion).length === 1, h);
  // Otro usuario reportando el mismo evento (planta + enfermedad + fecha): 409, sin duplicar.
  const a3 = await call('POST', '/afectaciones/enfermedades', T.doc, { ...b, observacion: 'Otro usuario, mismo evento' });
  chk('otro usuario, mismo evento -> 409', a3.s === 409 && /ya existe un registro/i.test(JSON.stringify(a3.j)), a3);
  // Dos envíos simultáneos del mismo evento: queda uno solo.
  const f2 = new Date(Date.now() - (400 + Math.floor(Math.random() * 300)) * 86400000).toISOString().slice(0, 10);
  const b2 = { ...b, fechaDeteccion: f2, observacion: 'Simultáneo ' + Date.now() };
  const [p1, p2] = await Promise.all([call('POST', '/afectaciones/enfermedades', T.est, b2), call('POST', '/afectaciones/enfermedades', T.doc, b2)]);
  const h2 = await call('GET', '/plantas/3/enfermedades', T.est);
  chk('envíos simultáneos -> un solo registro', h2.j.filter(x => x.fechaDeteccion === f2 && x.enfermedadId === e).length === 1 && [p1.s, p2.s].sort().join() === '201,409', { p1: p1.s, p2: p2.s });
  // Misma enfermedad en otra fecha SÍ es un evento nuevo (la enfermedad puede reaparecer).
  const f3 = new Date(Date.now() - (700 + Math.floor(Math.random() * 300)) * 86400000).toISOString().slice(0, 10);
  const a4 = await call('POST', '/afectaciones/enfermedades', T.est, { ...b, fechaDeteccion: f3, observacion: 'Reaparece ' + Date.now() });
  chk('misma enfermedad en otra fecha -> evento nuevo', a4.s === 201 && !a4.j.duplicado, a4);
  // Otra enfermedad en la misma planta y fecha: permitido (una planta puede tener varias).
  const e2 = (await call('GET', '/catalogo/enfermedades', T.est)).j[2].codigo;
  const a5 = await call('POST', '/afectaciones/enfermedades', T.est, { ...b, enfermedadId: e2, observacion: 'Otra enfermedad ' + Date.now() });
  chk('otra enfermedad, misma planta y fecha -> permitido', a5.s === 201, a5);
  // Registrar no toca el estado general de la planta.
  const pl = await call('GET', '/lotes/2/plantas', T.est);
  chk('registrar no cambia el estado general de la planta', pl.j.data.find(x => x.id === 3).estadoPlanta === estadoAntes, pl);
  console.log(`\nTOTAL ${ok} PASS / ${fail} FAIL`);
})();
