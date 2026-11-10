/** Fechas en hora de Ecuador (UTC-5 todo el año, sin horario de verano). */
const OFFSET_MS = 5 * 3600 * 1000;
const DIA_MS = 86400 * 1000;

/** Instante (ms) de una fecha. Las fechas sin zona se interpretan como hora local de Ecuador. */
export function instante(f: string | Date): number {
  if (f instanceof Date) return f.getTime();
  if (/^\d{4}-\d{2}-\d{2}$/.test(f)) return Date.parse(`${f}T00:00:00-05:00`);
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(f)) return Date.parse(f);
  return Date.parse(`${f.replace(' ', 'T')}-05:00`);
}

/** Día local "YYYY-MM-DD". */
export function diaLocal(f: string | Date): string {
  return new Date(instante(f) - OFFSET_MS).toISOString().slice(0, 10);
}

/** Días calendario entre dos fechas (b - a). */
export function diasEntre(a: string | Date, b: string | Date): number {
  return Math.round((instante(diaLocal(b)) - instante(diaLocal(a))) / DIA_MS);
}

/** "26/10/2026". */
export function fechaCorta(f: string | Date): string {
  const [y, m, d] = diaLocal(f).split('-');
  return `${d}/${m}/${y}`;
}

/** "26/10/2026 06:00". */
export function fechaHora(f: string | Date): string {
  const iso = new Date(instante(f) - OFFSET_MS).toISOString();
  return `${fechaCorta(f)} ${iso.slice(11, 16)}`;
}

export function horasEntre(a: string | Date, b: string | Date): number {
  return (instante(b) - instante(a)) / 3600000;
}

export function sumarDias(dia: string, n: number): string {
  return diaLocal(new Date(instante(dia) + n * DIA_MS + 12 * 3600 * 1000));
}
