import { Instantanea } from '../conocimiento/base-conocimiento';
import { buscarEntidades, cubre, EntidadKb, TerminoGlosario } from '../conocimiento/lexico';
import { contieneFrase, normalizar, tokens } from '../conocimiento/texto';
import { LoteInfo } from '../datos/tipos';

/** Un turno que el cliente reenvía (el servidor no guarda conversaciones). */
export interface Turno {
  rol: 'usuario' | 'asistente';
  texto: string;
  sugerencias?: string[];
}

/** Últimos `max` turnos, cada uno recortado a `maxCaracteres`. */
export function recortarHistorial(h: Turno[] | undefined, max: number, maxCaracteres = 1500): Turno[] {
  return (h ?? [])
    .filter((t) => t && (t.rol === 'usuario' || t.rol === 'asistente') && typeof t.texto === 'string')
    .slice(-max)
    .map((t) => ({ ...t, texto: t.texto.slice(0, maxCaracteres), sugerencias: (t.sugerencias ?? []).slice(0, 8).map((s) => String(s).slice(0, 200)) }));
}

const NUMEROS: Record<string, number> = { uno: 1, una: 1, primera: 1, primero: 1, dos: 2, segunda: 2, segundo: 2, tres: 3, tercera: 3, tercero: 3, cuatro: 4, cuarta: 4, cuarto: 4, cinco: 5, quinta: 5, quinto: 5 };

/** Si el mensaje es solo un número ("2", "la 2", "opción dos"), devuelve ese número. */
export function numeroElegido(mensaje: string): number | null {
  const n = normalizar(mensaje).replace(/^(la|el|opcion|numero|nro|n)\s+/, '').replace(/^(opcion|numero)\s+/, '').trim();
  if (/^\d{1,2}$/.test(n)) return Number(n);
  return NUMEROS[n] ?? null;
}

/** Opciones numeradas que ofreció el último turno del asistente (las que mandó el cliente o las del texto). */
export function opcionesPrevias(historial: Turno[]): string[] {
  const ultimo = [...historial].reverse().find((t) => t.rol === 'asistente');
  if (!ultimo) return [];
  if (ultimo.sugerencias?.length) return ultimo.sugerencias;
  const out: string[] = [];
  for (const l of ultimo.texto.split('\n')) {
    const m = /^\s*(\d{1,2})[.)]\s+(.+?)\s*$/.exec(l);
    if (m && Number(m[1]) === out.length + 1) out.push(m[2]);
  }
  return out;
}

/** Lote mencionado en el texto (por código, nombre o "lote 4"); prefiere los activos. */
export function loteEnTexto(texto: string, lotes: LoteInfo[]): { lote: LoteInfo | null; ambiguos: LoteInfo[] } {
  const n = normalizar(texto).replace(/\blote (uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b/g, (_, w: string) =>
    `lote ${['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez'].indexOf(w) + 1}`,
  );
  const porCodigo = lotes.filter((l) => contieneFrase(n, normalizar(l.codigo)));
  let candidatos = porCodigo.length ? porCodigo : lotes.filter((l) => contieneFrase(n, normalizar(l.nombre)));
  if (!candidatos.length) candidatos = lotesParciales(texto, n, lotes);
  if (!candidatos.length) return { lote: null, ambiguos: [] };
  const activos = candidatos.filter((l) => l.estado === 'ACTIVO');
  const lista = activos.length ? activos : candidatos;
  if (lista.length === 1) return { lote: lista[0], ambiguos: [] };
  return { lote: null, ambiguos: lista };
}

/**
 * Nombres parciales y alias (Fase 1 del consolidado): «lote A» / «el A» → el lote cuyo nombre termina en A (Norte A);
 * «norte» → Norte A y Norte B (ambiguo: se pregunta cuál); «L1» → «Lote 1». Solo con los nombres reales de la BD.
 */
export function lotesParciales(original: string, n: string, lotes: LoteInfo[]): LoteInfo[] {
  const letra = /\b(?:lote|el)\s+([A-Z])\b(?!\s*\d)/.exec(original)?.[1] ?? /\blote ([a-z])\b(?! ?\d)/.exec(n)?.[1]?.toUpperCase();
  if (letra) {
    const c = lotes.filter((l) => new RegExp(`\\s${letra}$`, 'i').test(l.nombre.trim()));
    if (c.length) return c;
  }
  const corto = /\bl(\d{1,2})\b/.exec(n);
  if (corto) {
    const c = lotes.filter((l) => normalizar(l.nombre) === `lote ${corto[1]}`);
    if (c.length) return c;
  }
  // Primera palabra distintiva del nombre ("norte" de "Norte A"); "lote" no cuenta.
  return lotes.filter((l) => {
    const w = normalizar(l.nombre).split(' ')[0];
    return w !== 'lote' && w.length >= 4 && contieneFrase(n, w);
  });
}

/** Término del glosario nombrado en el texto (el alias más largo gana). */
export function terminoEnTexto(texto: string, glosario: TerminoGlosario[]): TerminoGlosario | null {
  const toks = tokens(texto);
  let mejor: { t: TerminoGlosario; peso: number } | null = null;
  for (const t of glosario) {
    for (const a of t.alias) {
      if (!cubre(toks, a)) continue;
      const peso = tokens(a).length;
      if (!mejor || peso > mejor.peso) mejor = { t, peso };
    }
  }
  return mejor?.t ?? null;
}

/** Entidad y lote de los que se venía hablando (del turno más reciente hacia atrás). */
export function contextoPrevio(historial: Turno[], kb: Instantanea, lotes: LoteInfo[]): { entidad: EntidadKb | null; lote: LoteInfo | null } {
  let entidad: EntidadKb | null = null;
  let lote: LoteInfo | null = null;
  // El tema es lo que preguntó la persona: en cada intercambio manda la ficha que nombró el usuario; la que aparece en la
  // respuesta de Anona («el mancozeb ayuda a prevenir la alternariosis») solo cuenta si el usuario no nombró ninguna.
  for (let i = historial.length - 1; i >= 0 && !entidad; i--) {
    const t = historial[i];
    if (t.rol === 'usuario') entidad = buscarEntidades(t.texto, kb.entidades)[0] ?? null;
    else {
      const u = historial[i - 1]?.rol === 'usuario' ? historial[i - 1] : null;
      const delUsuario = u ? buscarEntidades(u.texto, kb.entidades)[0] ?? null : null;
      entidad = delUsuario ?? buscarEntidades(t.texto, kb.entidades)[0] ?? null;
      if (u) i--;
    }
  }
  for (const t of [...historial].reverse()) {
    if (!lote) lote = loteEnTexto(t.texto, lotes).lote;
    if (lote) break;
  }
  return { entidad, lote };
}

/** Último mensaje del usuario anterior al actual. */
export function ultimoMensajeUsuario(historial: Turno[]): string | null {
  return [...historial].reverse().find((t) => t.rol === 'usuario')?.texto ?? null;
}

/** ¿El asistente terminó su último turno con preguntas aclaratorias? */
export function asistentePreguntoAntes(historial: Turno[]): boolean {
  const u = [...historial].reverse().find((t) => t.rol === 'asistente');
  // Desde el pulido 2 se hace una sola pregunta a la vez: basta con que el último turno termine preguntando.
  return !!u && ((u.texto.match(/\?/g) ?? []).length >= 2 || /\?\s*$/.test(u.texto.trim()));
}
