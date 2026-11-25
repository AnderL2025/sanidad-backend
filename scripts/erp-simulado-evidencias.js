/**
 * SOLO PARA PRUEBAS LOCALES: rutas de fotos de evidencia del ERP (contrato «Fotos de evidencia: integración para
 * Producción y Sanidad» de García, 23/11 con el cambio del 24/11), mientras backend-agronomia no esté en esta PC.
 *
 * Igual que el resto del simulador, NO ESCRIBE EN LA BASE: lee `evidencias_foto`, `fito_afectaciones`, `tareas` y
 * `tipos_tarea`; las fotos nuevas quedan en memoria y sus archivos en una carpeta temporal (SIM_UPLOADS_DIR).
 * Las 8 fotos de ejemplo de la base se sirven desde la carpeta `uploads` del zip del grupo (SIM_UPLOADS).
 *
 * Lo que hace como el ERP real: 401 sin sesión, 503 si la base no tiene la v13, 400 (uuid, destino, fecha), 403 (no es
 * el dueño), 404 (el evento aún no existe), 409 (evento ANULADO, tarea CANCELADA, uuid repetido con otro archivo),
 * 413 (> 5 MB), 415 (no es imagen: se mira el contenido), 422 (5 fotos visibles), 429 (demasiadas seguidas),
 * 200 si el mismo uuid llega con el mismo archivo. Al guardar un JPEG le quita los metadatos (EXIF, GPS incluido).
 * Lo que NO hace: no gira ni reduce la foto ni la vuelve a codificar (el ERP real usa sharp); la guarda tal como llega,
 * así una prueba puede medir lo que comprimió la app. La miniatura es el mismo archivo.
 *
 * Variables: SIM_UPLOADS (carpeta uploads del zip), SIM_UPLOADS_DIR (dónde guardar las nuevas), SIM_SIN_V13=1 (responder
 * 503 como sobre una base sin la v13), SIM_LIMITE_FOTOS (subidas por minuto y usuario antes del 429; 30 por defecto).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_VISIBLES = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_CON_ZONA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/** Tipo real del archivo por sus primeros bytes (no por la extensión). */
function tipoDeImagen(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Ancho y alto de un JPEG (marcador SOF) o de un PNG (IHDR). */
function medidas(b, mime) {
  if (mime === 'image/png') return { ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20) };
  if (mime !== 'image/jpeg') return { ancho: 0, alto: 0 };
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const largo = b.readUInt16BE(i + 2);
    if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { alto: b.readUInt16BE(i + 5), ancho: b.readUInt16BE(i + 7) };
    i += 2 + largo;
  }
  return { ancho: 0, alto: 0 };
}

/** Copia del JPEG sin APP1–APP15 ni comentarios: se van el EXIF, el GPS y la miniatura de la cámara. */
function sinMetadatos(b) {
  const partes = [b.slice(0, 2)];
  let i = 2;
  while (i + 4 <= b.length && b[i] === 0xff) {
    const m = b[i + 1];
    if (m === 0xda) break; // inicio de los datos de la imagen: de aquí al final se copia todo
    const largo = b.readUInt16BE(i + 2);
    const quitar = (m >= 0xe1 && m <= 0xef) || m === 0xfe;
    if (!quitar) partes.push(b.slice(i, i + 2 + largo));
    i += 2 + largo;
  }
  partes.push(b.slice(i));
  return Buffer.concat(partes);
}

/** multipart/form-data mínimo: campos de texto y un archivo. */
function leerMultipart(cuerpo, tipo) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(tipo || '');
  if (!m) return null;
  const limite = Buffer.from(`--${m[1] || m[2]}`);
  const campos = {};
  let archivo = null;
  let i = cuerpo.indexOf(limite);
  while (i !== -1) {
    const inicio = i + limite.length;
    if (cuerpo.slice(inicio, inicio + 2).toString() === '--') break;
    const finCab = cuerpo.indexOf('\r\n\r\n', inicio);
    if (finCab === -1) break;
    const cab = cuerpo.slice(inicio, finCab).toString('utf8');
    const sig = cuerpo.indexOf(limite, finCab);
    if (sig === -1) break;
    const datos = cuerpo.slice(finCab + 4, sig - 2); // sin el \r\n antes del límite
    const nombre = /name="([^"]*)"/i.exec(cab)?.[1];
    if (nombre) {
      if (/filename="/i.test(cab)) archivo = { campo: nombre, datos, tipo: /content-type:\s*([^\r\n]+)/i.exec(cab)?.[1]?.trim() };
      else campos[nombre] = datos.toString('utf8');
    }
    i = sig;
  }
  return { campos, archivo };
}

const leerCuerpo = (req, max) => new Promise((ok, mal) => {
  const trozos = [];
  let total = 0;
  let grande = false;
  req.on('data', (c) => { total += c.length; if (total > max) grande = true; else trozos.push(c); });
  req.on('end', () => ok({ buf: Buffer.concat(trozos), grande }));
  req.on('error', mal);
});

function crearEvidencias({ q, json, error, estadoTarea }) {
  const carpeta = process.env.SIM_UPLOADS_DIR || path.join(os.tmpdir(), 'erp-simulado-evidencias');
  const semillas = process.env.SIM_UPLOADS || '';
  const limitePorMinuto = +(process.env.SIM_LIMITE_FOTOS || 30);
  let v13 = false;
  let conUuidEvento = false;
  let siguienteId = 1;
  const nuevas = new Map(); // id → ficha (más ruta en disco)
  const borradas = new Set(); // ids de la base "borrados" (solo en memoria)
  const ocultas = new Map(); // id de la base → {motivo, por}
  const subidas = new Map(); // usuario → marcas de tiempo del último minuto

  async function iniciar() {
    fs.mkdirSync(carpeta, { recursive: true });
    const [r] = await q("SELECT to_regclass('evidencias_foto') IS NOT NULL AS hay, EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'fito_afectaciones' AND column_name = 'uuid') AS uuid");
    v13 = r.hay && process.env.SIM_SIN_V13 !== '1';
    conUuidEvento = r.uuid;
    if (v13) siguienteId = +(await q('SELECT coalesce(max(id), 0) + 1000 AS n FROM evidencias_foto'))[0].n;
    console.log(`EVIDENCIAS: ${v13 ? `v13 presente; ids nuevos desde ${siguienteId}` : 'SIN v13 → la subida responde 503'}; archivos en ${carpeta}` +
      (semillas ? `; fotos de ejemplo desde ${semillas}` : '; sin SIM_UPLOADS (las 8 fotos de ejemplo no se podrán abrir)'));
  }

  const ficha = (f) => ({
    id: f.id, uuid: f.uuid, tarea_id: f.tarea_id ?? null, registro_id: f.registro_id ?? null, afectacion_evento_id: f.afectacion_evento_id ?? null,
    usuario_id: f.usuario_id, ancho: f.ancho, alto: f.alto, tamano_bytes: f.tamano_bytes, tomada_en: f.tomada_en ?? null, subida_en: f.subida_en,
    oculta: !!f.oculta, motivo_ocultar: f.motivo_ocultar ?? null,
    url: `/agronomia/evidencias/${f.id}/archivo`, url_miniatura: `/agronomia/evidencias/${f.id}/archivo?tam=miniatura`,
  });

  async function deLaBase(where, p) {
    if (!v13) return [];
    const filas = await q(
      `SELECT id, uuid::text, tarea_id, registro_id, afectacion_evento_id, usuario_id, ruta, ancho, alto, tamano_bytes, sha256,
              tomada_en, subida_en, oculta, motivo_ocultar FROM evidencias_foto WHERE ${where} ORDER BY id`, p);
    return filas.filter((f) => !borradas.has(f.id)).map((f) => (ocultas.has(f.id) ? { ...f, oculta: true, motivo_ocultar: ocultas.get(f.id).motivo } : f));
  }

  async function todas(filtro) {
    const [campo, valor] = filtro;
    const base = await deLaBase(`${campo} = $1`, [valor]);
    return [...base, ...[...nuevas.values()].filter((f) => f[campo] === valor)];
  }

  async function buscar(id) {
    return nuevas.get(id) ?? (await deLaBase('id = $1', [id]))[0] ?? null;
  }

  const visibles = (lista) => lista.filter((f) => !f.oculta).length;
  const tiene = (u, p) => String(u.rol).toUpperCase() === 'ADMINISTRADOR' || (u.permisos || []).includes(p);
  const puedeVer = (u, f) => f.usuario_id === u.id || tiene(u, 'AGRO_ACTIVIDADES') || (f.afectacion_evento_id != null && tiene(u, 'FITO_REGISTRAR'));

  function limitar(u) {
    const ahora = Date.now();
    const marcas = (subidas.get(u.id) || []).filter((t) => ahora - t < 60e3);
    marcas.push(ahora);
    subidas.set(u.id, marcas);
    return marcas.length > limitePorMinuto;
  }

  async function subir(req, res, u) {
    if (!v13) return error(res, 503, 'Las fotos de evidencia aún no están disponibles en el servidor (falta la v13 de la base)');
    if (limitar(u)) return error(res, 429, 'Demasiadas fotos seguidas: espera un momento e inténtalo de nuevo');
    const { buf, grande } = await leerCuerpo(req, MAX_BYTES + 512 * 1024);
    if (grande) return error(res, 413, 'La foto pesa más de 5 MB');
    const mp = leerMultipart(buf, req.headers['content-type']);
    if (!mp) return error(res, 400, 'La foto debe enviarse como multipart/form-data');
    const { campos, archivo } = mp;
    if (!archivo || archivo.campo !== 'archivo' || !archivo.datos.length) return error(res, 400, 'Falta el archivo de la foto (campo archivo)');
    if (archivo.datos.length > MAX_BYTES) return error(res, 413, 'La foto pesa más de 5 MB');
    if (!campos.uuid || !UUID.test(campos.uuid)) return error(res, 400, 'Falta el uuid de la foto o no es un UUID válido');
    if (campos.tomada_en && (!ISO_CON_ZONA.test(campos.tomada_en) || isNaN(Date.parse(campos.tomada_en)))) return error(res, 400, 'tomada_en debe ser una fecha ISO 8601 con zona');

    let eventoId = campos.afectacion_evento_id ? Number(campos.afectacion_evento_id) : null;
    const tareaId = campos.tarea_id ? Number(campos.tarea_id) : null;
    if (!eventoId && campos.afectacion_evento_uuid) {
      if (!conUuidEvento) return error(res, 400, 'Este servidor aún no acepta afectacion_evento_uuid: usa afectacion_evento_id');
      const [e] = await q('SELECT id FROM fito_afectaciones WHERE uuid = $1', [campos.afectacion_evento_uuid]);
      if (!e) return error(res, 404, 'El evento de Sanidad aún no existe');
      eventoId = e.id;
    }
    const destinos = [eventoId, tareaId].filter((x) => x != null).length;
    if (destinos !== 1) return error(res, 400, 'La foto debe ir a una tarea o a un evento de Sanidad (uno solo)');
    if ((eventoId != null && !(eventoId > 0)) || (tareaId != null && !(tareaId > 0))) return error(res, 400, 'El id de destino no es válido');

    if (eventoId) {
      const [e] = await q('SELECT id, registrado_por, estado FROM fito_afectaciones WHERE id = $1', [eventoId]);
      if (!e) return error(res, 404, 'El evento de Sanidad aún no existe');
      if (e.registrado_por !== u.id) return error(res, 403, 'El evento es de otro usuario');
      if (e.estado === 'ANULADO') return error(res, 409, 'El evento está anulado y no acepta fotos nuevas');
    } else {
      const [t] = await q('SELECT id, usuario_id, estado::text AS estado FROM tareas WHERE id = $1', [tareaId]);
      if (!t) return error(res, 404, 'La tarea aún no existe');
      if (t.usuario_id !== u.id) return error(res, 403, 'La tarea es de otro usuario');
      if ((estadoTarea(tareaId) ?? t.estado) === 'CANCELADA') return error(res, 409, 'La tarea está cancelada');
    }

    const mime = tipoDeImagen(archivo.datos);
    if (!mime) return error(res, 415, 'El archivo no es una imagen (JPEG, PNG o WebP)');
    const sha256 = crypto.createHash('sha256').update(archivo.datos).digest('hex');

    const previa = [...nuevas.values()].find((f) => f.uuid === campos.uuid) ?? (await deLaBase('uuid = $1', [campos.uuid]))[0];
    if (previa) {
      if (previa.sha256 !== sha256) return error(res, 409, 'Ese uuid ya existe con otro archivo');
      return json(res, 200, ficha(previa));
    }
    const lista = await todas(eventoId ? ['afectacion_evento_id', eventoId] : ['tarea_id', tareaId]);
    if (visibles(lista) >= MAX_VISIBLES) return error(res, 422, `Ya hay ${MAX_VISIBLES} fotos visibles: es el máximo`);

    const datos = mime === 'image/jpeg' ? sinMetadatos(archivo.datos) : archivo.datos;
    const { ancho, alto } = medidas(datos, mime);
    const archivoLocal = path.join(carpeta, `${campos.uuid}.${mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1]}`);
    fs.writeFileSync(archivoLocal, datos);
    const f = {
      id: siguienteId++, uuid: campos.uuid, tarea_id: tareaId, registro_id: null, afectacion_evento_id: eventoId, usuario_id: u.id,
      ancho, alto, tamano_bytes: datos.length, sha256, mime, archivoLocal,
      tomada_en: campos.tomada_en ? new Date(campos.tomada_en).toISOString() : null, subida_en: new Date().toISOString(), oculta: false,
    };
    nuevas.set(f.id, f);
    return json(res, 201, ficha(f));
  }

  async function archivo(res, u, id, miniatura) {
    const f = await buscar(id);
    if (!f) return error(res, 404, 'La foto no existe');
    if (!puedeVer(u, f)) return error(res, 403, 'No puedes ver esta foto');
    let ruta = f.archivoLocal;
    if (!ruta && semillas) {
      const rel = miniatura ? String(f.ruta).replace(/\.jpg$/, '_min.jpg') : f.ruta;
      for (const c of [path.join(semillas, rel), path.join(semillas, String(f.ruta))]) if (fs.existsSync(c)) { ruta = c; break; }
    }
    if (!ruta || !fs.existsSync(ruta)) return error(res, 404, 'El archivo de la foto no está en este servidor');
    res.writeHead(200, { 'content-type': f.mime || 'image/jpeg', 'cache-control': 'private, max-age=300' });
    res.end(fs.readFileSync(ruta));
  }

  async function borrar(res, u, id) {
    const f = await buscar(id);
    if (!f) return error(res, 404, 'La foto no existe');
    if (f.usuario_id !== u.id) return error(res, 403, 'Solo quien subió la foto puede borrarla');
    if (f.afectacion_evento_id) {
      const [e] = await q('SELECT estado FROM fito_afectaciones WHERE id = $1', [f.afectacion_evento_id]);
      if (e && e.estado !== 'REGISTRADO') return error(res, 409, 'La foto ya es parte del historial: el registro fue validado o anulado');
    } else {
      const [t] = await q('SELECT estado::text AS estado FROM tareas WHERE id = $1', [f.tarea_id]);
      if ((estadoTarea(f.tarea_id) ?? t?.estado) === 'FINALIZADA') return error(res, 409, 'La foto ya es parte del historial: la tarea está finalizada');
    }
    if (nuevas.has(id)) { fs.rmSync(nuevas.get(id).archivoLocal, { force: true }); nuevas.delete(id); } else borradas.add(id);
    res.writeHead(204); res.end();
  }

  async function ocultar(req, res, u, id, cuerpo) {
    if (!tiene(u, 'AGRO_ACTIVIDADES')) return error(res, 403, 'Solo el docente puede ocultar fotos');
    const b = await cuerpo(req);
    const f = await buscar(id);
    if (!f) return error(res, 404, 'La foto no existe');
    if (b.oculta && !String(b.motivo || '').trim()) return error(res, 400, 'Para ocultar una foto hay que dar el motivo');
    if (nuevas.has(id)) Object.assign(nuevas.get(id), { oculta: !!b.oculta, motivo_ocultar: b.oculta ? b.motivo : null });
    else if (b.oculta) ocultas.set(id, { motivo: b.motivo, por: u.id }); else ocultas.delete(id);
    return json(res, 200, ficha(await buscar(id)));
  }

  /** Atiende las rutas de evidencias; devuelve false si la ruta no es suya. */
  async function manejar(req, res, u, ruta, url, cuerpo) {
    if (ruta === '/evidencias' && req.method === 'POST') { await subir(req, res, u); return true; }
    if (ruta === '/evidencias' && req.method === 'GET') {
      if (!v13) { json(res, 200, []); return true; }
      const filtro = ['afectacion_evento_id', 'tarea_id', 'registro_id'].find((k) => url.searchParams.get(k));
      if (!filtro) { error(res, 400, 'Indica afectacion_evento_id, tarea_id o registro_id'); return true; }
      const valor = Number(url.searchParams.get(filtro));
      if (!(valor > 0)) { error(res, 400, `${filtro} no es válido`); return true; }
      json(res, 200, (await todas([filtro, valor])).filter((f) => puedeVer(u, f)).map(ficha));
      return true;
    }
    const m = /^\/evidencias\/(\d+)(\/archivo|\/ocultar)?$/.exec(ruta);
    if (!m) return false;
    if (!v13) { error(res, 503, 'Las fotos de evidencia aún no están disponibles en el servidor'); return true; }
    const id = +m[1];
    if (req.method === 'GET' && m[2] === '/archivo') await archivo(res, u, id, url.searchParams.get('tam') === 'miniatura');
    else if (req.method === 'DELETE' && !m[2]) await borrar(res, u, id);
    else if (req.method === 'PATCH' && m[2] === '/ocultar') await ocultar(req, res, u, id, cuerpo);
    else error(res, 404, 'Ruta no encontrada');
    return true;
  }

  return { iniciar, manejar, fotosDeTarea: (id) => todas(['tarea_id', id]).then((l) => l.map(ficha)) };
}

module.exports = { crearEvidencias, tipoDeImagen, medidas, sinMetadatos, leerMultipart };
