import { normalizar } from '../conocimiento/texto';
import { Turno } from './conversacion';

/**
 * Lenguaje para quien recién aprende (reglas/ajustes/lenguaje.json):
 * - la primera vez que un término técnico aparece en la conversación, se explica en una frase (texto respaldado por la base);
 * - la jerga se cambia por palabras sencillas.
 * Se aplica igual a la respuesta del modelo y a la del redactor del sistema.
 */

export interface Explicacion {
  termino: string;
  patron: string;
  texto: string;
  respaldo: string[];
}

export interface AjustesLenguaje {
  max_explicaciones_por_respuesta?: number;
  explicaciones?: Explicacion[];
  jerga?: [string, string][];
  max_palabras_frase?: number;
}

function conMayuscula(original: string, reemplazo: string): string {
  return original.charAt(0) === original.charAt(0).toUpperCase() && original.charAt(0) !== original.charAt(0).toLowerCase()
    ? reemplazo.charAt(0).toUpperCase() + reemplazo.slice(1)
    : reemplazo;
}

/** "sintomatología" → "lo que se ve", respetando la mayúscula inicial. */
export function sinJerga(t: string, cfg: AjustesLenguaje = {}): string {
  let out = t;
  for (const [p, r] of cfg.jerga ?? []) out = out.replace(new RegExp(`(?<!\\p{L})(${p})(?!\\p{L})`, 'giu'), (m) => conMayuscula(m, r));
  return out;
}

/**
 * Agrega la explicación del primer término técnico que aparece en la respuesta y que no se ha nombrado antes en la
 * conversación (ni en la pregunta). Se inserta justo después de la oración donde aparece.
 */
export function explicarTerminos(respuesta: string, mensaje: string, historial: Turno[], cfg: AjustesLenguaje = {}): { texto: string; explicados: string[] } {
  const max = cfg.max_explicaciones_por_respuesta ?? 1;
  const antes = [mensaje, ...historial.map((h) => h.texto)].join(' ');
  const explicados: string[] = [];
  let texto = respuesta;
  const candidatas = (cfg.explicaciones ?? [])
    .map((e) => ({ e, re: new RegExp(`(?<!\\p{L})(${e.patron})(?!\\p{L})`, 'iu') }))
    .map((x) => ({ ...x, pos: texto.search(x.re) }))
    .filter((x) => x.pos >= 0)
    .sort((a, b) => a.pos - b.pos);
  for (const { e, re } of candidatas) {
    if (explicados.length >= max) break;
    if (re.test(antes)) continue;
    // Ya explicado en la respuesta (p. ej. la definición de la propia ficha).
    if (normalizar(texto).includes(normalizar(e.texto.split(/[.;]/)[0]).slice(0, 40))) continue;
    const m = re.exec(texto);
    if (!m) continue;
    // Fin de la oración donde aparece (no se corta una lista numerada ni un paréntesis).
    const desde = m.index;
    const fin = texto.slice(desde).search(/[.!?](\s|$)/);
    if (fin < 0) continue;
    const corte = desde + fin + 1;
    texto = `${texto.slice(0, corte)} ${e.texto}${texto.slice(corte)}`;
    explicados.push(e.termino);
  }
  return { texto, explicados };
}

/** Oraciones de una respuesta (para medir el largo de frase). */
export function oracionesDe(t: string): string[] {
  return t
    .replace(/\n+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[¿¡A-ZÁÉÍÓÚÑ0-9])/)
    .map((s) => s.trim())
    .filter(Boolean);
}
