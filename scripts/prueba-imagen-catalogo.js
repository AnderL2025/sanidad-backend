/**
 * Imagen oficial de la ficha del catálogo, contra el servidor real (backend de Sanidad corriendo):
 * subir → ver → reemplazar → quitar, con un token de DOCENTE y otro de ESTUDIANTE, y al final que en la carpeta de
 * imágenes no quede ningún archivo huérfano.
 *
 * Usa una ficha que NO tenga imagen y la deja como estaba (sin imagen). No borra filas: el catálogo solo cambia su
 * imagen_url y deja su rastro en `auditoria`. Aun así, córrelo contra una copia desechable de la base.
 *
 * Variables:
 *   BASE                  http://localhost:3007/api/v1
 *   TOKEN_DOCENTE         por defecto u3  (token del login simulado, scripts/mock-servicios.js)
 *   TOKEN_ESTUDIANTE      por defecto u12
 *   CATALOGO_UPLOADS_DIR  la MISMA carpeta que usa el backend (para buscar huérfanos)
 * Uso:  CATALOGO_UPLOADS_DIR=... node scripts/prueba-imagen-catalogo.js [--salida archivo.md]
 */
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:3007/api/v1';
const ORIGEN = new URL(BASE).origin;
const DOC = process.env.TOKEN_DOCENTE || 'u3';
const EST = process.env.TOKEN_ESTUDIANTE || 'u12';
const CARPETA = process.env.CATALOGO_UPLOADS_DIR;
const salida = process.argv.includes('--salida') ? process.argv[process.argv.indexOf('--salida') + 1] : null;
if (!CARPETA) {
  console.error('Falta CATALOGO_UPLOADS_DIR (la carpeta de imágenes del backend), para comprobar que no queden huérfanos.');
  process.exit(2);
}

const lineas = [];
const log = (s) => { console.log(s); lineas.push(s); };
let ok = 0, fallos = 0;
function verifica(nombre, cond, detalle = '') {
  if (cond) { ok++; log(`  ✔ ${nombre}`); } else { fallos++; log(`  ✘ ${nombre} ${detalle}`); }
  return cond;
}

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF\0'), Buffer.alloc(40 * 1024, 7), Buffer.from([0xff, 0xd9])]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(30 * 1024, 3)]);
const archivos = () => (fs.existsSync(CARPETA) ? fs.readdirSync(CARPETA).sort() : []);

async function api(method, ruta, tok) {
  const r = await fetch(BASE + ruta, { method, headers: tok ? { authorization: `Bearer ${tok}` } : {} });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}
async function subir(ruta, tok, buf, { campo = 'archivo', nombre = 'foto.jpg', tipo = 'image/jpeg', dos = false } = {}) {
  const fd = new FormData();
  if (buf) fd.append(campo, new Blob([buf], { type: tipo }), nombre);
  if (dos) fd.append(campo, new Blob([buf], { type: tipo }), 'otra.jpg');
  const r = await fetch(`${BASE}/catalogo/${ruta}/imagen`, { method: 'POST', headers: tok ? { authorization: `Bearer ${tok}` } : {}, body: fd });
  let d = null; try { d = await r.json(); } catch {}
  return { s: r.status, d };
}
async function ver(url, tok) {
  const r = await fetch(ORIGEN + url, { headers: tok ? { authorization: `Bearer ${tok}` } : {} });
  return { s: r.status, tipo: r.headers.get('content-type'), cuerpo: Buffer.from(await r.arrayBuffer()) };
}

(async () => {
  log(`# Imagen oficial del catálogo contra ${BASE}`);
  log(`Fecha: ${new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil' })}`);
  const antes = archivos();

  const lista = await api('GET', '/catalogo/enfermedades', EST);
  if (!verifica('el estudiante lista las enfermedades (200)', lista.s === 200 && Array.isArray(lista.d), `${lista.s}`)) process.exit(1);
  const ficha = lista.d.find((f) => f.imagenUrl == null);
  if (!ficha) { log('  ✘ no hay ninguna enfermedad sin imagen para probar'); process.exit(1); }
  const ruta = `enfermedades/${ficha.id}`;
  log(`\nFicha de prueba: ${ficha.id} «${ficha.nombreComun}» (sin imagen)`);

  log('\n## Subir');
  const e403 = await subir(ruta, EST, JPEG);
  verifica('estudiante sube → 403', e403.s === 403, `${e403.s}`);
  verifica('sin sesión → 401', (await subir(ruta, null, JPEG)).s === 401);
  const a = await subir(ruta, DOC, JPEG);
  verifica('docente sube un JPEG → 201', a.s === 201, `${a.s} ${JSON.stringify(a.d)}`);
  const urlA = a.d?.imagenUrl ?? '';
  verifica('imagenUrl es la ruta con que se sirve (no la del disco)', /^\/api\/v1\/catalogo\/imagenes\/enfermedad_\d+_[0-9a-f-]{36}\.jpg$/.test(urlA), urlA);
  const nombreA = path.basename(urlA);
  verifica('el archivo está en la carpeta', fs.existsSync(path.join(CARPETA, nombreA)));

  log('\n## Ver');
  const vEst = await ver(urlA, EST);
  verifica('el estudiante la ve → 200 image/jpeg, mismos bytes', vEst.s === 200 && vEst.tipo === 'image/jpeg' && vEst.cuerpo.equals(JPEG), `${vEst.s} ${vEst.tipo}`);
  verifica('sin sesión no se ve → 401 (la carpeta no es pública)', (await ver(urlA, null)).s === 401);
  const uno = await api('GET', `/catalogo/${ruta}`, EST);
  verifica('la ficha trae la imagenUrl nueva', uno.d?.imagenUrl === urlA);

  log('\n## Errores');
  verifica('sin archivo → 400', (await subir(ruta, DOC, null)).s === 400);
  verifica('dos archivos → 400', (await subir(ruta, DOC, JPEG, { dos: true })).s === 400);
  verifica('ficha inexistente → 404', (await subir('enfermedades/999999', DOC, JPEG)).s === 404);
  const grande = await subir(ruta, DOC, Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(5 * 1024 * 1024 + 1, 1)]));
  verifica('más de 5 MB → 413', grande.s === 413, `${grande.s} ${JSON.stringify(grande.d?.message)}`);
  const texto = await subir(ruta, DOC, Buffer.from('no soy una imagen'), { nombre: 'x.jpg', tipo: 'image/jpeg' });
  verifica('texto disfrazado de .jpg → 415', texto.s === 415, `${texto.s}`);
  for (const malo of ['..%2F..%2Fpackage.json', '..%2F..%2F.env', '%2E%2E%2F%2E%2E%2Fpackage.json']) {
    const r = await ver(`/api/v1/catalogo/imagenes/${malo}`, DOC);
    verifica(`«${decodeURIComponent(malo)}» no sale de la carpeta (${r.s})`, (r.s === 404 || r.s === 400) && !/^image\/|text\/plain/.test(r.tipo || '') && !r.cuerpo.includes('DB_PASSWORD') && !r.cuerpo.includes('"dependencies"'));
  }
  verifica('después de los errores la imagen sigue siendo la misma', (await api('GET', `/catalogo/${ruta}`, EST)).d?.imagenUrl === urlA);

  log('\n## Reemplazar');
  const b = await subir(ruta, DOC, PNG, { nombre: 'b.png', tipo: 'image/png' });
  verifica('docente sube otra (PNG) → 201', b.s === 201, `${b.s}`);
  const urlB = b.d?.imagenUrl ?? '';
  verifica('la nueva es otra dirección', urlB && urlB !== urlA);
  verifica('el archivo anterior se borró del disco', !fs.existsSync(path.join(CARPETA, nombreA)));
  verifica('la anterior ya no se sirve → 404', (await ver(urlA, EST)).s === 404);
  const vB = await ver(urlB, EST);
  verifica('la nueva se sirve como image/png', vB.s === 200 && vB.tipo === 'image/png' && vB.cuerpo.equals(PNG), `${vB.s} ${vB.tipo}`);

  log('\n## Quitar');
  verifica('estudiante quita → 403', (await api('DELETE', `/catalogo/${ruta}/imagen`, EST)).s === 403);
  verifica('docente quita → 204', (await api('DELETE', `/catalogo/${ruta}/imagen`, DOC)).s === 204);
  verifica('quitar otra vez → 204 (idempotente)', (await api('DELETE', `/catalogo/${ruta}/imagen`, DOC)).s === 204);
  verifica('la ficha queda sin imagen', (await api('GET', `/catalogo/${ruta}`, EST)).d?.imagenUrl === null);
  verifica('la que estaba ya no se sirve → 404', (await ver(urlB, EST)).s === 404);

  log('\n## Huérfanos');
  const despues = archivos();
  verifica(`la carpeta quedó como estaba (${antes.length} archivo(s) antes, ${despues.length} después)`, JSON.stringify(antes) === JSON.stringify(despues), JSON.stringify(despues));

  log(`\n**${ok}/${ok + fallos}** comprobaciones bien.`);
  if (salida) fs.writeFileSync(salida, lineas.join('\n') + '\n');
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
