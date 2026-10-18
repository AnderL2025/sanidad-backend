// Prueba del CRUD del catálogo. Uso: JWT_SECRET=<el de tu .env> node scripts/prueba-catalogo-crud.js
// Crea y luego desactiva fichas de prueba (no borra filas).
const jwt = require('jsonwebtoken');
const B = process.env.API || 'http://localhost:3000/api/v1';
const tok = (sub, rol) => jwt.sign({ sub, cedula: '1', correo: 'x@y.z', nombres: 'N', apellidos: 'A', rol }, process.env.JWT_SECRET, { expiresIn: '1h' });
const T = { admin: tok(1, 'ADMINISTRADOR'), doc: tok(3, 'DOCENTE'), est: tok(2, 'ESTUDIANTE') };
let ok = 0, fail = 0;
const call = async (m, p, t, b) => { const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined }); let j; try { j = await r.json(); } catch { j = null; } return { s: r.status, j }; };
const chk = (n, c, x) => { c ? ok++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : '  -> ' + JSON.stringify(x).slice(0, 300))); };
(async () => {
  const u = Date.now();
  let r = await call('POST', '/catalogo/enfermedades', T.doc, { nombreComun: '  Mildiu ' + u + ' ', nombreCientifico: '', clasificacion: '  Fungosa ', sintomas: ['a', ' a ', '', 'b'], nivelImportancia: 'Alto' });
  chk('crear enfermedad (recorta, ""→null, dedup)', r.s === 201 && r.j.nombreComun === 'Mildiu ' + u && r.j.nombreCientifico === null && r.j.clasificacion === 'Fungosa' && JSON.stringify(r.j.sintomas) === '["a","b"]', r);
  const e = r.j;
  r = await call('POST', '/catalogo/enfermedades', T.doc, { nombreComun: 'MILDIU ' + u }); chk('duplicado (mismo código) -> 409', r.s === 409, r);
  r = await call('POST', '/catalogo/enfermedades', T.doc, { nombreComun: '   ' }); chk('nombre en blanco -> 400', r.s === 400, r);
  r = await call('POST', '/catalogo/enfermedades', T.doc, { nombreComun: '!!!' }); chk('nombre sin letras -> 400', r.s === 400, r);
  r = await call('POST', '/catalogo/enfermedades', T.doc, { nombreComun: 'X', foo: 1 }); chk('campo desconocido -> 400', r.s === 400, r);
  r = await call('PATCH', '/catalogo/enfermedades/' + e.id, T.doc, { codigo: 'otro' }); chk('no se puede cambiar el código -> 400', r.s === 400, r);
  r = await call('PATCH', '/catalogo/enfermedades/' + e.id, T.doc, { nombreComun: '' }); chk('nombre vacío al editar -> 400', r.s === 400, r);
  r = await call('PATCH', '/catalogo/enfermedades/' + e.id, T.doc, { nombreCientifico: 'Plasmopara', sintomas: [] }); chk('editar OK', r.s === 200 && r.j.nombreCientifico === 'Plasmopara' && r.j.sintomas.length === 0 && r.j.codigo === e.codigo, r);
  r = await call('POST', '/catalogo/tratamientos', T.doc, { nombreComun: 'Fungicida ' + u, dosis: '2 ml/L', relacionados: [e.id, 999999] }); chk('tratamiento con relacionado inexistente -> 400', r.s === 400, r);
  r = await call('POST', '/catalogo/tratamientos', T.doc, { nombreComun: 'Fungicida ' + u, dosis: '2 ml/L', relacionados: [e.id, e.id], productoId: 999999 }); chk('producto inexistente -> 400', r.s === 400, r);
  r = await call('POST', '/catalogo/tratamientos', T.doc, { nombreComun: 'Fungicida ' + u, dosis: '2 ml/L', relacionados: [e.id, e.id] }); chk('crear tratamiento vinculado (dedup)', r.s === 201 && JSON.stringify(r.j.relacionados) === JSON.stringify([e.id]), r);
  const t = r.j;
  r = await call('GET', `/catalogo/enfermedades/${e.id}/tratamientos`, T.est); chk('enfermedad lista su tratamiento', r.s === 200 && r.j.some(x => x.id === t.id), r);
  r = await call('GET', '/catalogo/enfermedades?q=mildiu%20' + u, T.est); chk('búsqueda q por nombre', r.s === 200 && r.j.length === 1 && r.j[0].id === e.id, r);
  r = await call('GET', '/catalogo/enfermedades?q=plasmopar', T.est); chk('búsqueda q por nombre científico', r.s === 200 && r.j.some(x => x.id === e.id), r);
  r = await call('GET', '/catalogo/enfermedades?q=%25', T.est); chk('q con % no rompe ni lista todo', r.s === 200 && r.j.length === 0, r);
  r = await call('GET', '/catalogo/enfermedades?limite=2', T.est); chk('limite=2', r.s === 200 && r.j.length === 2, r);
  r = await call('DELETE', '/catalogo/enfermedades/' + e.id, T.est); chk('estudiante no elimina -> 403', r.s === 403, r);
  r = await call('DELETE', '/catalogo/enfermedades/' + e.id, T.doc); chk('docente desactiva', r.s === 200, r);
  r = await call('DELETE', '/catalogo/enfermedades/' + e.id, T.doc); chk('desactivar dos veces es idempotente', r.s === 200 && /ya estaba/.test(r.j.mensaje), r);
  r = await call('GET', '/catalogo/enfermedades', T.est); chk('inactiva no sale en la lista', !r.j.some(x => x.id === e.id), r);
  r = await call('GET', '/catalogo/enfermedades?inactivos=true', T.doc); chk('inactivos=true la incluye', r.j.some(x => x.id === e.id && x.estado === 'INACTIVO'), r);
  r = await call('POST', '/catalogo/enfermedades', T.doc, { nombreComun: 'Mildiu ' + u }); chk('crear duplicado de inactiva -> 409 con pista', r.s === 409 && /restáuralo/.test(JSON.stringify(r.j)), r);
  r = await call('POST', `/catalogo/enfermedades/${e.id}/restaurar`, T.est); chk('estudiante no restaura -> 403', r.s === 403, r);
  r = await call('POST', `/catalogo/enfermedades/${e.id}/restaurar`, T.doc); chk('docente restaura', r.s === 200 && r.j.estado === 'ACTIVO', r);
  r = await call('GET', '/catalogo/enfermedades', T.est); chk('restaurada vuelve a la lista', r.j.some(x => x.id === e.id), r);
  r = await call('GET', '/catalogo/enfermedades/999999', T.est); chk('ficha inexistente -> 404', r.s === 404, r);
  r = await call('GET', '/catalogo/cosas', T.est); chk('ruta desconocida -> 404', r.s === 404, r);
  // limpieza lógica
  await call('DELETE', '/catalogo/tratamientos/' + t.id, T.doc); await call('DELETE', '/catalogo/enfermedades/' + e.id, T.doc);
  console.log(`\nCRUD ${ok} PASS / ${fail} FAIL`);
})();
