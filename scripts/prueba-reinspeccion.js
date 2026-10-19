// Prueba de la configuración de reinspección. Uso: JWT_SECRET=<.env> node scripts/prueba-reinspeccion.js
const jwt = require('jsonwebtoken');
const B = process.env.API || 'http://localhost:3000/api/v1';
const tok = (sub, rol) => jwt.sign({ sub, cedula: '1', correo: 'x@y.z', nombres: 'N', apellidos: 'A', rol }, process.env.JWT_SECRET, { expiresIn: '1h' });
const T = { admin: tok(1, 'ADMINISTRADOR'), doc: tok(3, 'DOCENTE'), est: tok(2, 'ESTUDIANTE') };
let ok = 0, fail = 0;
const call = async (m, p, t, b) => { const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); let j; try { j = await r.json(); } catch { j = null; } return { s: r.status, j }; };
const chk = (n, c, x) => { c ? ok++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x).slice(0, 300))); };
(async () => {
  let r = await call('GET', '/configuracion/reinspeccion'); chk('sin token -> 401', r.s === 401, r);
  r = await call('GET', '/configuracion/reinspeccion', T.est); chk('estudiante lee', r.s === 200 && Number.isInteger(r.j.dias), r);
  r = await call('PATCH', '/configuracion/reinspeccion', T.est, { dias: 5 }); chk('estudiante NO cambia (403)', r.s === 403, r);
  r = await call('PATCH', '/configuracion/reinspeccion', T.doc, { dias: 10 }); chk('docente cambia', r.s === 200 && r.j.dias === 10 && r.j.definido, r);
  r = await call('GET', '/configuracion/reinspeccion', T.est); chk('estudiante ve el nuevo valor', r.j.dias === 10, r);
  for (const d of [0, 366, 2.5, 'a']) { r = await call('PATCH', '/configuracion/reinspeccion', T.admin, { dias: d }); chk(`dias=${d} -> 400`, r.s === 400, r); }
  r = await call('PATCH', '/configuracion/reinspeccion', T.admin, { dias: 7 }); chk('admin vuelve a 7', r.s === 200 && r.j.dias === 7, r);
  console.log(`\n${ok} PASS / ${fail} FAIL`);
})();
