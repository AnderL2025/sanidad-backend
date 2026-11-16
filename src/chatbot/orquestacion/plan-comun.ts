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
  /** Milisegundos de la consulta de datos (medición por etapa, Fase 6). */
  msDatos?: number;
}

/** Nombre de insumo; si es un producto restringido, lo marca en la misma línea (el registro se respeta como hecho). */
export function insumoTxt(kb: Instantanea, nombre: string | null | undefined): string {
  if (!nombre) return 'sin producto registrado';
  const n = normalizar(nombre);
  const r = ((kb.ajustes.validacion?.productos_restringidos ?? []) as { nombre: string }[]).some((x) => n.includes(normalizar(x.nombre)));
  return r ? `${nombre} (producto prohibido o sin registro vigente)` : nombre;
}

export function plantilla(t: string, v: Record<string, string | number>): string {
  return t.replace(/\{(\w+)\}/g, (m, k: string) => (v[k] != null ? String(v[k]) : m));
}

/** Número con coma decimal no; se muestra tal cual con punto para no alterar el dato (0.5, 84.2). */
export function num(x: number | null | undefined, unidad = ''): string {
  if (x == null) return 'sin dato';
  // Decimales con coma (10,3; 2,5 g/L), igual que en los sensores (Fase 1 del consolidado).
  const s = Number.isInteger(x) ? String(x) : String(Math.round(x * 10) / 10).replace('.', ',');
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
  // Sin letra antes (con tildes incluidas): "mediría el" no es "a el".
  return t
    .replace(/(?<!\p{L})de el\b/gu, 'del')
    .replace(/(?<!\p{L})a el\b/gu, 'al')
    .replace(/(?<!\p{L})De el\b/gu, 'Del')
    .replace(/(?<!\p{L})A el\b/gu, 'Al');
}

/** "a, b y c". */
export function unirLista(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`;
}

/**
 * Concordancia final de textos y sugerencias: "de el" → "del", "a el" → "al", "de Lote 1" → "del Lote 1",
 * "en Lote 1" → "en el Lote 1", "a Lote 1" → "al Lote 1". Nombres como "Norte A" no cambian ("de Norte A").
 */
const SUBJUNTIVO: Record<string, string> = { indica: 'indique', muestra: 'muestre', explica: 'explique', cuenta: 'cuente', ayuda: 'ayude', amplía: 'amplíe', da: 'dé', revisa: 'revise', pasa: 'pase', dice: 'diga' };

export function gramatica(t: string): string {
  return contracciones(t)
    // "¿Quieres que te indica…?" → "¿Quieres que te indique…?" (deseo + que + verbo: subjuntivo).
    .replace(/\b((?:quier|quis|dese|gustar|prefier)\p{L}*) que (te|le|les|lo|la) (indica|muestra|explica|cuenta|ayuda|amplía|da|revisa|pasa|dice)\b/giu, (_m, v: string, p: string, verbo: string) => `${v} que ${p} ${SUBJUNTIVO[verbo.toLowerCase()] ?? verbo}`)
    .replace(/\b([Dd])e (Lote \d)/g, '$1el $2')
    .replace(/\b([Ee])n (Lote \d)/g, '$1n el $2')
    .replace(/\b([Aa]) (Lote \d)/g, (_m, a: string, l: string) => `${a === 'A' ? 'Al' : 'al'} ${l}`);
}

/**
 * Nombre común con artículo para usarlo dentro de una frase: "la antracnosis", "el cuatzo", "los ácaros",
 * "la cochinilla harinosa", "el perforador del fruto". Heurística por la terminación de la primera palabra.
 */
export function conArticulo(nombre: string): string {
  const n = nombre.replace(/\s*\(.*\)\s*$/, '').trim();
  const primera = n.split(' ')[0].toLowerCase();
  // Plural femenino (hormigas, pudriciones, escamas) → «las»; plural masculino (ácaros, insecticidas) → «los».
  const art = /(as|iones)$/.test(primera) && !/^(insecticidas|herbicidas|fungicidas)$/.test(primera) ? 'las' : /(is|a|ión|ion|dad|tud)$/.test(primera) ? 'la' : /s$/.test(primera) ? 'los' : 'el';
  return `${art} ${n.charAt(0).toLowerCase()}${n.slice(1)}`;
}
