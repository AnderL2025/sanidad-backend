import { Instantanea } from '../conocimiento/base-conocimiento';
import { Fragmento, Seccion } from '../conocimiento/divisor';
import { cubre, EntidadKb } from '../conocimiento/lexico';
import { normalizar, tokens } from '../conocimiento/texto';
import { Borrador, Fuente } from './borrador';

/** Sección de la base de conocimientos lista para mostrar, con su fragmento de origen. */
export interface SeccionKb {
  etiqueta: string;
  texto: string;
  fragmento: Fragmento;
}

let frasesInternas: RegExp | null = /chatbot|base de conocimiento|este documento|nota de (uso|coherencia|mantenimiento)/i;

/** Frases del conocimiento que hablan del chatbot o del documento (reglas/ajustes/indice.json › frases_internas). */
export function configurarFrasesInternas(patrones: string[]): void {
  frasesInternas = patrones.length ? new RegExp(patrones.join('|'), 'i') : null;
}

/** Quita las oraciones que contienen una frase interna (p. ej. "…el chatbot debe indicar…"); el resto queda igual. */
function sinFrasesInternas(linea: string): string {
  if (!frasesInternas || !frasesInternas.test(linea)) return linea;
  const oraciones = linea.split(/(?<=[.!?])\s+/);
  return oraciones.filter((o) => !frasesInternas!.test(o)).join(' ');
}

/** Quita referencias internas (nombres de archivo, "ver PLAGA 01", frases sobre el chatbot) sin cambiar el contenido técnico. */
export function limpiarTextoKb(t: string): string {
  return t
    .split('\n')
    .map(sinFrasesInternas)
    .map((l) =>
      l
        .replace(/\s*\((?:ver |véase )[^)]*\)/gi, '')
        .replace(/\s*\((?:PLAGA|ENFERMEDAD|PRODUCTO) \d+[^)]*\)/g, '')
        .replace(/[^.]*\b\d{2}_[A-Z_]+\.md\b[^.]*\.?/g, '')
        .replace(/`/g, '')
        .replace(/\s{2,}/g, ' ')
        .trimEnd(),
    )
    .filter((l) => !/^\s*[-•]?\s*Nota de (uso|coherencia|mantenimiento):/i.test(l))
    .filter((l, i, arr) => l.trim() || (i > 0 && arr[i - 1].trim()))
    .join('\n')
    .trim();
}

/** Texto de sección como lista corta: hasta `max` líneas, con viñetas si son varias. */
export function comoLista(texto: string, max = 6): string {
  const lineas = limpiarTextoKb(texto)
    .split('\n')
    .map((l) => l.replace(/^[•\-–]\s*/, '').trim())
    .filter(Boolean);
  if (lineas.length <= 1) return lineas[0] ?? '';
  return lineas.slice(0, max).map((l) => `- ${l}`).join('\n');
}

function internas(kb: Instantanea): Set<string> {
  return new Set(((kb.ajustes.indice?.secciones_internas ?? []) as string[]).map(normalizar));
}

export function esInterna(kb: Instantanea, etiqueta: string): boolean {
  const e = normalizar(etiqueta);
  return [...internas(kb)].some((i) => e === i || e.startsWith(i));
}

/** Secciones de la ficha de una entidad, en el orden pedido (las etiquetas se comparan sin tildes ni mayúsculas). */
export function seccionesDe(kb: Instantanea, e: EntidadKb, etiquetas: string[]): SeccionKb[] {
  const frs = kb.fragmentos.filter((f) => f.archivo === e.archivo && f.bloque === e.bloque);
  const out: SeccionKb[] = [];
  for (const et of etiquetas.map(normalizar)) {
    for (const f of frs) {
      for (const s of f.secciones) {
        if (normalizar(s.etiqueta) === et || normalizar(s.etiqueta).startsWith(et)) out.push({ etiqueta: s.etiqueta, texto: s.texto, fragmento: f });
      }
    }
  }
  return out;
}

export interface ProductoKb {
  entidad: EntidadKb;
  restringido: boolean;
  secciones: SeccionKb[];
}

const ETIQUETAS_CONTROLA = ['enfermedades que controla', 'enfermedades que ayuda a prevenir', 'plagas que controla', 'plaga que controla', 'uso', 'uso confirmado en la granja', 'organismos de referencia'];

/** Productos de la base de conocimientos cuya ficha dice que controlan (o previenen) la entidad. */
export function productosPara(kb: Instantanea, e: EntidadKb): ProductoKb[] {
  const out: ProductoKb[] = [];
  for (const p of kb.entidades.filter((x) => x.tipo === 'PRODUCTO')) {
    const frs = kb.fragmentos.filter((f) => f.archivo === p.archivo && f.bloque === p.bloque);
    const controla = frs.flatMap((f) => f.secciones).filter((s) => ETIQUETAS_CONTROLA.includes(normalizar(s.etiqueta)));
    const encabezado = p.nombreCompleto;
    const toksControla = tokens(controla.map((s) => s.texto).join(' ') + ' ' + encabezado);
    if (!e.alias.some((a) => cubre(toksControla, a))) continue;
    const todo = normalizar(frs.map((f) => f.texto).join(' '));
    const restringido = /no recomendad/.test(normalizar(encabezado)) || /no recomendados|prohibid/.test(todo);
    out.push({ entidad: p, restringido, secciones: frs.flatMap((f) => f.secciones.map((s: Seccion) => ({ etiqueta: s.etiqueta, texto: s.texto, fragmento: f }))) });
  }
  return out;
}

/** Registra fuentes y fragmentos usados en el borrador (sin repetir). */
export function citar(b: Borrador, secciones: SeccionKb[]) {
  for (const s of secciones) {
    const ya = b.conocimiento.find((c) => c.fragmento.id === s.fragmento.id);
    if (ya) {
      if (!ya.secciones.includes(s.etiqueta)) ya.secciones.push(s.etiqueta);
    } else b.conocimiento.push({ fragmento: s.fragmento, secciones: [s.etiqueta] });
    const f: Fuente = { tipo: 'conocimiento', archivo: s.fragmento.archivo, seccion: s.etiqueta || s.fragmento.bloque, titulo: tituloFuente(s.fragmento, s.etiqueta) };
    if (!b.fuentes.some((x) => x.archivo === f.archivo && x.seccion === f.seccion && x.titulo === f.titulo)) b.fuentes.push(f);
  }
}

const NOMBRE_CATEGORIA: Record<string, string> = {
  CULTIVO: 'Cultivo', ENFERMEDAD: 'Enfermedades', PLAGA: 'Plagas', PRODUCTO: 'Productos', PRACTICA: 'Prácticas preventivas', SENSOR: 'Sensores', GLOSARIO: 'Glosario',
};

export function tituloFuente(f: Fragmento, seccion: string): string {
  const partes = [`Base de conocimientos › ${NOMBRE_CATEGORIA[f.categoria] ?? 'General'}`];
  const nombre = f.entidad ? f.entidad.split(/\s+—\s+|\s+\(/)[0] : f.bloque;
  if (nombre) partes.push(nombre);
  if (seccion && seccion !== nombre) partes.push(seccion);
  return partes.join(' › ');
}

export function citarDatos(b: Borrador, titulo: string) {
  if (!b.fuentes.some((f) => f.tipo === 'datos' && f.titulo === titulo)) b.fuentes.push({ tipo: 'datos', titulo });
}

/** "Alternariosis (Alternaria spp.)". */
export function nombreConCientifico(e: EntidadKb): string {
  return e.nombreCientifico ? `${e.nombre} (${e.nombreCientifico.replace(/\.$/, '')})` : e.nombre;
}

/** Sección de la base de conocimientos por etiqueta (p. ej. una alerta de 05_PRACTICAS_PREVENTIVAS.md). */
export function seccionPorEtiqueta(kb: Instantanea, contiene: string): SeccionKb | null {
  const n = normalizar(contiene);
  for (const f of kb.fragmentos) for (const s of f.secciones) if (normalizar(s.etiqueta).includes(n)) return { etiqueta: s.etiqueta, texto: s.texto, fragmento: f };
  return null;
}

/**
 * Acciones de una alerta del conocimiento, redactadas para el usuario: "Recomendar inspección inmediata" → "hacer una
 * inspección inmediata", "Sugerir revisar hojas y frutos" → "revisar hojas y frutos". Se descartan las viñetas que son
 * instrucciones para el asistente ("Advertir…", "Informar…").
 */
export function accionesDeAlerta(texto: string): string[] {
  return texto
    .split('\n')
    .filter((l) => /^\s*[-•]/.test(l))
    .map((l) => l.replace(/^\s*[-•]\s*/, '').replace(/\.$/, '').trim())
    .filter((l) => l && !/^(advertir|informar|indicar|explicar|mencionar)\b/i.test(l))
    .map((l) => l.replace(/^(recomendar|sugerir|proponer)\s+/i, ''))
    .map((l) => (/^inspecci[oó]n\b/i.test(l) ? `hacer una ${l}` : l))
    .map((l) => l.charAt(0).toLowerCase() + l.slice(1));
}
