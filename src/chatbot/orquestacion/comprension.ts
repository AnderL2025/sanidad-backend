import { contieneFrase, normalizar } from '../conocimiento/texto';

/**
 * Comprensión de la pregunta: abreviaturas, modismos y patrones con comodín.
 * Solo cambia cómo se ENTIENDE la pregunta; la respuesta siempre usa lenguaje neutro.
 */

export interface AjustesComprension {
  abreviaturas?: Record<string, string>;
  modismos?: { frase: string; significa: string }[];
  /** Frases de varias palabras que dicta mal el reconocimiento de voz («pe hache» → «ph»). */
  voz?: Record<string, string>;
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
  let base = normalizar(texto);
  for (const [de, a2] of Object.entries(a.voz ?? {})) base = base.replace(new RegExp(`\\b${de}\\b`, 'g'), a2);
  const normal = base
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

const UNIDADES: Record<string, number> = {
  cero: 0, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12,
  trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20,
  veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27,
  veintiocho: 28, veintinueve: 29,
};
const DECENAS: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100 };

/**
 * Números dichos con letras → dígitos (Fase 1 del consolidado; también corrige lo que entrega el micrófono):
 * «lote tres» → «lote 3», «cero punto cinco» → «0.5», «treinta y uno grados» → «31 grados». No toca «un» ni «una».
 */
export function numerosEnLetras(texto: string): string {
  const sinTilde = (w: string) => w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const valor = (w: string) => UNIDADES[sinTilde(w)] ?? DECENAS[sinTilde(w)];
  const toks = texto.split(/(\s+)/);
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    let v = /^\s+$/.test(w) ? undefined : valor(w.replace(/[¿?¡!.,;:]+$/, ''));
    if (v == null) {
      out.push(w);
      continue;
    }
    const cola = /[¿?¡!.,;:]+$/.exec(w)?.[0] ?? '';
    let j = i;
    // «treinta y uno»
    if (DECENAS[sinTilde(w.replace(cola, ''))] && v < 100 && toks[j + 2] === 'y' && UNIDADES[sinTilde(toks[j + 4] ?? '')] != null && UNIDADES[sinTilde(toks[j + 4])] < 10) {
      v += UNIDADES[sinTilde(toks[j + 4])];
      j += 4;
    }
    let num = String(v);
    // «cinco punto cinco», «cero coma cinco»
    if (/^(punto|coma)$/i.test(toks[j + 2] ?? '') && valor(toks[j + 4] ?? '') != null) {
      num = `${num}.${valor(toks[j + 4])}`;
      j += 4;
    }
    out.push(num + (j === i ? cola : ''));
    i = j;
  }
  return out.join('');
}
