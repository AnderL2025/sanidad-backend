/**
 * Utilidades de texto en español: sin tildes, sin mayúsculas, plurales simples y distancia de edición.
 * No contienen conocimiento del cultivo: solo cómo comparar palabras.
 */

/** Palabras vacías del español (no aportan a la búsqueda). */
const VACIAS = new Set(
  (
    'a al algo algun alguna algunas alguno algunos ante antes aqui asi aun bajo bien cada como con contra cual cuales ' +
    'cuando de del desde donde dos e el ella ellas ellos en entre era es esa esas ese eso esos esta estan estas este esto ' +
    'estos fue ha hace hacia han hasta hay he la las le les lo los mas me mi mis mucho muy ni no nos o otra otro para pero ' +
    'poco por porque que quien se sea segun ser si sido sin sobre son su sus tambien tan te tener tengo tiene tienen todo ' +
    'todos tu tus u un una unas uno unos usted ustedes y ya yo mio mia esta estoy estamos sus cuanto cuanta cuantos cuantas ' +
    'debo debe deben puedo puede pueden quiero necesito favor dime decir saber hola gracias'
  ).split(' '),
);

/** Minúsculas, sin tildes (conserva la ñ como n) y solo letras/números/espacios. */
export function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9%.,]+/g, ' ')
    .replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Raíz simple: quita plurales y algunas terminaciones frecuentes para que "hojas" = "hoja". */
export function raiz(t: string): string {
  if (t.length <= 4 || /^\d/.test(t)) return t;
  let r = t;
  if (r.endsWith('ces')) r = r.slice(0, -3) + 'z';
  else if (r.endsWith('ones')) r = r.slice(0, -2);
  else if (/[^aeiou]es$/.test(r) && r.length > 5) r = r.slice(0, -2);
  else if (r.endsWith('s')) r = r.slice(0, -1);
  // Gerundios y sustantivos verbales: "secándose", "secando", "secamiento" → "sec".
  const v = /(amientos?|imientos?|andose|iendose|ando|iendo)$/.exec(r);
  if (v && r.length - v[0].length >= 3) return r.slice(0, -v[0].length);
  // Género: "negra" = "negro", "pequeña" = "pequeño", "fruta" = "fruto".
  if (/[^aeiou][ao]$/.test(r) && r.length > 4) return r.slice(0, -1);
  return r;
}

/** Palabras significativas (normalizadas y con raíz). */
export function tokens(s: string, conVacias = false): string[] {
  const n = normalizar(s);
  if (!n) return [];
  return n
    .split(' ')
    .filter((t) => t.length > 1 || /\d/.test(t))
    .filter((t) => conVacias || !VACIAS.has(t))
    .map(raiz);
}

export function esVacia(t: string): boolean {
  return VACIAS.has(t);
}

/** Distancia de Levenshtein con corte temprano (devuelve max+1 si se pasa). */
export function distancia(a: string, b: string, max = 2): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let minFila = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < minFila) minFila = v;
    }
    if (minFila > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Errores de escritura tolerados según el largo de la palabra. */
export function toleranciaPara(t: string): number {
  if (t.length >= 9) return 2;
  if (t.length >= 5) return 1;
  return 0;
}

/** ¿La frase normalizada `aguja` aparece como palabras completas dentro de `pajar` (ambas normalizadas)? */
export function contieneFrase(pajar: string, aguja: string): boolean {
  if (!aguja) return false;
  return ` ${pajar} `.includes(` ${aguja} `);
}

/** Estimación barata de tokens del modelo (≈ 4 caracteres por token en español). */
export function estimarTokens(s: string): number {
  return Math.ceil(s.length / 4);
}
