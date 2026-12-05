import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import { join, resolve, sep } from 'path';
import { TipoFito } from './entities/fito.entities';

/**
 * Imagen oficial de una ficha del catálogo (la pone el docente o el administrador; el estudiante solo la ve).
 * La app la comprime antes de subirla (1200 px, JPEG 80): el servidor solo valida y guarda, sin librerías nativas.
 * No tiene nada que ver con las fotos de evidencia de las afectaciones, que van al ERP.
 */

/** Tamaño máximo del archivo subido. */
export const BYTES_MAXIMO_IMAGEN = 5 * 1024 * 1024;

/** Ruta con la que se sirve (es lo que se guarda en fito_catalogo.imagen_url, nunca la ruta del disco). */
export const PREFIJO_URL_IMAGEN = '/api/v1/catalogo/imagenes/';

export interface FormatoImagen {
  ext: 'jpg' | 'png' | 'webp';
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
}

/** Formato real por los primeros bytes (firma), sin mirar el nombre ni el Content-Type del cliente. Null si no es uno aceptado. */
export function formatoDeImagen(b: Buffer): FormatoImagen | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

const MIME: Record<FormatoImagen['ext'], FormatoImagen['mime']> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Solo los nombres que genera el servidor: <tipo>_<id>_<uuid>.<ext>. Sin barras, sin puntos de más: un ".." no cabe. */
const NOMBRE_VALIDO = /^(enfermedad|plaga|tratamiento)_[1-9]\d{0,9}_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

/** Carpeta de las imágenes: CATALOGO_UPLOADS_DIR (por defecto ./uploads/catalogo). Se lee al usar. */
export function carpetaImagenes(): string {
  return resolve(process.env.CATALOGO_UPLOADS_DIR?.trim() || join('.', 'uploads', 'catalogo'));
}

/**
 * Ruta en el disco de un nombre de archivo, o null si el nombre no es uno de los que genera el servidor.
 * Doble seguro: la expresión estricta y, después, que la ruta resuelta siga dentro de la carpeta.
 */
export function rutaDeArchivo(nombre: string): string | null {
  if (typeof nombre !== 'string' || !NOMBRE_VALIDO.test(nombre)) return null;
  const carpeta = carpetaImagenes();
  const ruta = resolve(carpeta, nombre);
  return ruta.startsWith(carpeta + sep) ? ruta : null;
}

/** Nombre del archivo propio al que apunta imagen_url, o null si es otra cosa (vacía o una dirección externa puesta con PATCH). */
export function archivoDeUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith(PREFIJO_URL_IMAGEN)) return null;
  const nombre = url.slice(PREFIJO_URL_IMAGEN.length);
  return NOMBRE_VALIDO.test(nombre) ? nombre : null;
}

export function nuevoNombre(tipo: TipoFito, id: number, f: FormatoImagen): string {
  return `${tipo.toLowerCase()}_${id}_${randomUUID()}.${f.ext}`;
}

export function mimeDeArchivo(nombre: string): FormatoImagen['mime'] {
  return MIME[nombre.slice(nombre.lastIndexOf('.') + 1) as FormatoImagen['ext']] ?? 'image/jpeg';
}

/** Guarda el archivo sin pisar ninguno existente (el nombre lleva un uuid nuevo). */
export async function escribirImagen(nombre: string, datos: Buffer): Promise<void> {
  const ruta = rutaDeArchivo(nombre);
  if (!ruta) throw new Error(`Nombre de imagen inválido: ${nombre}`);
  await fs.mkdir(carpetaImagenes(), { recursive: true });
  await fs.writeFile(ruta, datos, { flag: 'wx' });
}

/** Borra un archivo propio. Si ya no estaba, no pasa nada. Devuelve false si no se pudo borrar por otra causa. */
export async function borrarImagen(nombre: string | null): Promise<boolean> {
  const ruta = nombre ? rutaDeArchivo(nombre) : null;
  if (!ruta) return true;
  try {
    await fs.unlink(ruta);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'ENOENT';
  }
}
