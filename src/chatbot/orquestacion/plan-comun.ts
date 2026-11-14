import { Instantanea } from '../conocimiento/base-conocimiento';
import { normalizar } from '../conocimiento/texto';
import { EntidadKb, TerminoGlosario } from '../conocimiento/lexico';
import { ContextoConsulta } from '../datos/contexto';
import { LoteInfo } from '../datos/tipos';
import { PreguntaComprendida } from './comprension';
import { Turno } from './conversacion';
import { ResultadoIntencion } from './intencion';

/** Todo lo que un planificador necesita para armar el borrador de una intención. */
export interface EntradaPlan {
  kb: Instantanea;
  textos: any; // reglas/ajustes/respuestas.json
  pregunta: PreguntaComprendida;
  intencion: ResultadoIntencion;
  entidad: EntidadKb | null;
  termino: TerminoGlosario | null;
  lote: LoteInfo | null;
  lotes: LoteInfo[];
  historial: Turno[];
  datos: ContextoConsulta | null;
  ahora: Date;
}

/** Nombre de insumo; si es un producto restringido, lo marca en la misma línea (el registro se respeta como hecho). */
export function insumoTxt(kb: Instantanea, nombre: string | null | undefined): string {
  if (!nombre) return 'sin producto registrado';
  const n = normalizar(nombre);
  const r = ((kb.ajustes.validacion?.productos_restringidos ?? []) as { nombre: string }[]).some((x) => n.includes(normalizar(x.nombre)));
  return r ? `${nombre} (producto prohibido o sin registro vigente según la base de conocimientos)` : nombre;
}

export function plantilla(t: string, v: Record<string, string | number>): string {
  return t.replace(/\{(\w+)\}/g, (m, k: string) => (v[k] != null ? String(v[k]) : m));
}

/** Número con coma decimal no; se muestra tal cual con punto para no alterar el dato (0.5, 84.2). */
export function num(x: number | null | undefined, unidad = ''): string {
  if (x == null) return 'sin dato';
  const s = Number.isInteger(x) ? String(x) : String(Math.round(x * 10) / 10);
  return unidad ? `${s} ${unidad}`.trim() : s;
}

/** "1 día", "3 días". */
export function diasTxt(n: number): string {
  return `${n} ${n === 1 ? 'día' : 'días'}`;
}

/** "del Lote 1", "de Norte A" (concordancia con el nombre del lote). */
export function delLote(nombre: string): string {
  return /^(el )?lote\b/i.test(nombre) ? `del ${nombre.replace(/^el /i, '')}` : `de ${nombre}`;
}

/** Corrige contracciones al rellenar plantillas: "de el" → "del", "a el" → "al" (sin tocar "de El Carmen"). */
export function contracciones(t: string): string {
  return t.replace(/\bde el\b/g, 'del').replace(/\ba el\b/g, 'al').replace(/\bDe el\b/g, 'Del').replace(/\bA el\b/g, 'Al');
}

/** "a, b y c". */
export function unirLista(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}
