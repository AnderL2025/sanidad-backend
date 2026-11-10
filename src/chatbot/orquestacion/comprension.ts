import { contieneFrase, normalizar } from '../conocimiento/texto';

/**
 * Comprensión de la pregunta: abreviaturas, modismos y patrones con comodín.
 * Solo cambia cómo se ENTIENDE la pregunta; la respuesta siempre usa lenguaje neutro.
 */

export interface AjustesComprension {
  abreviaturas?: Record<string, string>;
  modismos?: { frase: string; significa: string }[];
}

export interface PreguntaComprendida {
  original: string;
  /** Normalizado y con abreviaturas expandidas. */
  normal: string;
  /** `normal` + el significado de los modismos encontrados (para buscar e identificar la intención). */
  expandido: string;
  /** `normal` sin las frases de modismos (para detectar términos desconocidos). */
  sinModismos: string;
  modismos: string[];
}

export function comprender(texto: string, a: AjustesComprension = {}): PreguntaComprendida {
  const abrev = a.abreviaturas ?? {};
  const normal = normalizar(texto)
    .split(' ')
    .map((t) => abrev[t] ?? t)
    .join(' ');
  const hallados: { frase: string; significa: string }[] = [];
  let sinModismos = normal;
  for (const m of a.modismos ?? []) {
    const f = normalizar(m.frase);
    if (contieneFrase(normal, f)) {
      hallados.push(m);
      sinModismos = ` ${sinModismos} `.replace(` ${f} `, ' ').trim();
    }
  }
  const expandido = [normal, ...hallados.map((m) => normalizar(m.significa))].join(' ').trim();
  return { original: texto, normal, expandido, sinModismos, modismos: hallados.map((m) => m.frase) };
}

/** ¿El patrón ("fumig*", "estado del lote") aparece en el texto normalizado como palabras completas? */
export function coincide(texto: string, patron: string): boolean {
  const p = normalizar(patron.replace(/\*$/, '')) + (patron.endsWith('*') ? '*' : '');
  if (!p.endsWith('*')) return contieneFrase(texto, p);
  const base = p.slice(0, -1);
  const esc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^| )${esc}[a-z0-9]*( |$)`).test(texto);
}

export function algunoCoincide(texto: string, patrones: string[]): boolean {
  return patrones.some((p) => coincide(texto, p));
}

/** Valor numérico con unidad escrito por el usuario ("92 %", "26 °C", "5.5 de pH"). */
export function valorConUnidad(original: string): { valor: number; unidad: '%' | '°C' | 'pH' } | null {
  const m = /(\d+(?:[.,]\d+)?)\s*(%|°\s*c|grados|ºc|de ph)/i.exec(original) ?? /ph\s*(?:de|en|marca|=|:)?\s*(\d+(?:[.,]\d+)?)/i.exec(original);
  if (!m) return null;
  const valor = Number(m[1].replace(',', '.'));
  const u = (m[2] ?? 'ph').toLowerCase();
  return { valor, unidad: u.includes('%') ? '%' : u.includes('ph') ? 'pH' : '°C' };
}
