/* eslint-disable */
/**
 * A1 — Anular exige motivo y saca de pendientes.
 * La app no tiene pantalla para anular (decisión de alcance, CUMPLIMIENTO_SPRINTS.md),
 * así que esta prueba se hace contra la API, que es donde vive la regla.
 *
 * Uso (con los tres servicios levantados):
 *   node scripts/prueba-anulacion.js
 *   node scripts/prueba-anulacion.js docente2 estudiante9    (si los usuarios se llaman distinto)
 *
 * Crea una detección de prueba, intenta anularla sin motivo, la anula con motivo
 * y comprueba que desaparece de las activas. No borra nada.
 */
const fs = require('fs');

const API = process.env.API || 'http://localhost:3010/api/v1';
const AUTH = process.env.AUTH || 'http://localhost:3001';
const DOMINIO = process.env.DOMINIO_PRUEBA || '@demo.guanabana.test';
const ARCHIVO_CLAVE = process.env.CLAVE_PRUEBA_ARCHIVO
  || 'C:/Users/Ander/Downloads/guanabana_prueba (2)/clave-prueba.txt';

let CLAVE;
try {
  CLAVE = fs.readFileSync(ARCHIVO_CLAVE, 'utf8').trim().split(/\r?\n/).pop().trim();
} catch (e) {
  console.error(`No pude leer el archivo de claves en:\n  ${ARCHIVO_CLAVE}`);
  process.exit(2);
}

const correoDe = (x) => (x.includes('@') ? x : x + DOMINIO);
let ok = 0, mal = 0;
function verifica(titulo, cond, detalle) {
  if (cond) { ok++; console.log(`  OK   ${titulo}`); }
  else { mal++; console.log(`  FALLA ${titulo}${detalle ? '  →  ' + detalle : ''}`); }
}

async function login(correo) {
  const r = await fetch(`${AUTH}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ correo, password: CLAVE, cliente: 'movil', dispositivo: 'prueba-anulacion' }),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.access_token) throw new Error(`login de ${correo}: ${r.status} ${JSON.stringify(d)?.slice(0, 160)}`);
  return d.access_token;
}

async function api(method, ruta, tok, body) {
  const r = await fetch(API + ruta, {
    method, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}

(async () => {
  const docente = process.argv[2] || 'docente2';
  const alumno = process.argv[3] || 'estudiante9';

  console.log(`\nA1 — Anulación. Docente: ${docente} · Estudiante: ${alumno}\n`);
  const DOC = await login(correoDe(docente));
  const EST = await login(correoDe(alumno));

  // 1. Una detección de prueba
  const plantas = await api('GET', '/fitosanitario/catalogo?tipo=ENFERMEDAD', EST);
  const catalogoId = (Array.isArray(plantas.d) ? plantas.d : plantas.d?.data)?.[0]?.id;
  const lote = await api('GET', '/modo-prueba/lotes', EST);
  const loteId = (Array.isArray(lote.d) ? lote.d : lote.d?.data)?.[0]?.id ?? 1;
  const pl = await api('GET', `/modo-prueba/lotes/${loteId}/plantas`, EST);
  const plantaId = (Array.isArray(pl.d) ? pl.d : pl.d?.data)?.[0]?.id;

  if (!catalogoId || !plantaId) {
    console.error('No pude obtener catálogo o plantas. ¿Están los tres servicios levantados?');
    process.exit(1);
  }

  const hoy = new Date().toISOString().slice(0, 19);
  const det = await api('POST', '/fitosanitario/afectaciones', EST, {
    planta_id: plantaId, catalogo_id: catalogoId, severidad: 'LEVE',
    fecha: hoy, observacion: 'PRUEBA: anulación A1',
  });
  verifica('se crea la detección de prueba', det.s === 201 || det.s === 200, `${det.s} ${JSON.stringify(det.d)?.slice(0, 200)}`);
  const eventoId = det.d?.id;
  if (!eventoId) process.exit(1);
  console.log(`  (evento ${eventoId}, planta ${plantaId})\n`);

  // 2. Un estudiante no puede anular
  const porEst = await api('PATCH', `/fitosanitario/eventos/${eventoId}/estado`, EST, { estado: 'ANULADO', motivo: 'no debería' });
  verifica('un estudiante no puede anular (403)', porEst.s === 403, `${porEst.s}`);

  // 3. El docente, SIN motivo
  const sinMotivo = await api('PATCH', `/fitosanitario/eventos/${eventoId}/estado`, DOC, { estado: 'ANULADO' });
  verifica('anular sin motivo se rechaza (400)', sinMotivo.s === 400, `${sinMotivo.s} ${JSON.stringify(sinMotivo.d?.message)}`);
  verifica('… y el mensaje pide el motivo, en español',
    /motivo/i.test(JSON.stringify(sinMotivo.d?.message || '')), JSON.stringify(sinMotivo.d?.message));

  // 4. Motivo en blanco tampoco vale
  const blanco = await api('PATCH', `/fitosanitario/eventos/${eventoId}/estado`, DOC, { estado: 'ANULADO', motivo: '   ' });
  verifica('un motivo de solo espacios tampoco vale (400)', blanco.s === 400, `${blanco.s}`);

  // 5. Con motivo
  const conMotivo = await api('PATCH', `/fitosanitario/eventos/${eventoId}/estado`, DOC, { estado: 'ANULADO', motivo: 'PRUEBA: anulación' });
  verifica('con motivo se anula (200)', conMotivo.s === 200, `${conMotivo.s} ${JSON.stringify(conMotivo.d)?.slice(0, 200)}`);
  verifica('anular la DETECCION deja la afectación en ANULADA', conMotivo.d?.estado === 'ANULADA', String(conMotivo.d?.estado));

  // 6. Ya no está entre las activas
  const activas = await api('GET', '/fitosanitario/afectaciones?estado=ABIERTA&estado=EN_SEGUIMIENTO', DOC);
  const lista = Array.isArray(activas.d) ? activas.d : activas.d?.data ?? [];
  verifica('desaparece de las afectaciones activas',
    !lista.some((a) => a.afectacion_id === eventoId || a.id === eventoId));

  // 7. Sigue existiendo, marcada como anulada
  const anuladas = await api('GET', '/fitosanitario/afectaciones?estado=ANULADA', DOC);
  const listaAn = Array.isArray(anuladas.d) ? anuladas.d : anuladas.d?.data ?? [];
  verifica('sigue en el historial como ANULADA, no se borró',
    listaAn.some((a) => a.afectacion_id === eventoId || a.id === eventoId));

  // 8. No se puede volver a cambiar
  const otraVez = await api('PATCH', `/fitosanitario/eventos/${eventoId}/estado`, DOC, { estado: 'VALIDADO' });
  verifica('un evento anulado ya no cambia de estado (409)', otraVez.s === 409, `${otraVez.s}`);

  console.log(`\n${ok} correctas, ${mal} fallan.\n`);
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error('\nError:', e.message); process.exit(1); });
