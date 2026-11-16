import { normalizar } from '../conocimiento/texto';
import { Turno } from './conversacion';

/**
 * Seguimiento de la conversación (Fase 4 del pulido 2): "sí", "explícamelo más fácil", "¿por qué?", "¿y en el otro lote?".
 * Cada uno se convierte en una pregunta completa que el resto del sistema ya sabe responder.
 */

export type Seguimiento = 'si' | 'mas_facil' | 'por_que' | 'otro_lote' | 'cuales' | 'que_hacer' | 'relacion';

const AFIRMACIONES = ['si', 'sii', 'si por favor', 'si porfa', 'dale', 'ok', 'okey', 'claro', 'bueno', 'por favor', 'de acuerdo', 'si claro', 'claro que si', 'va', 'esta bien', 'si quiero', 'si gracias'];

export function tipoSeguimiento(mensaje: string): Seguimiento | null {
  const n = normalizar(mensaje);
  if (AFIRMACIONES.includes(n)) return 'si';
  if (/^(explica(me)?(lo|la)?|dimelo|dilo|repitelo|puedes explicar(lo|la|me)?)?\s*(mas (facil|sencillo|simple|claro)|con palabras (sencillas|simples)|que no entendi|no entendi)$/.test(n) || /^no (te )?entendi\b/.test(n) || /mas facil|mas sencillo|mas simple/.test(n) && n.split(' ').length <= 5) return 'mas_facil';
  if (/^(y )?(por que|porque|xq|pq)( es eso| sera| pasa eso| eso)?$/.test(n)) return 'por_que';
  if (/^(y )?cuales( son| plantas| son esas| son las plantas)?$/.test(n)) return 'cuales';
  if (/^(y )?(ahora )?(que|q) (puedo|debo|tengo que) hacer( ahora)?$/.test(n) || /^(y )?(ahora )?que hago( ahora)?$/.test(n)) return 'que_hacer';
  if (/^no (te )?entiendo$/.test(n)) return 'mas_facil';
  if (/^(y )?(en |del |de )?(el )?otro lote\b/.test(n) || /^(y )?(en )?el otro$/.test(n)) return 'otro_lote';
  // «¿Y después?», «¿qué más?»: continuar (la oferta pendiente o una pregunta amable de qué seguimos).
  if (/^(y )?(despues|luego|que mas|algo mas)$/.test(n)) return 'si';
  // «¿Tienen relación?» tras hablar de dos problemas: por qué aparece el último (la guía dice de qué depende).
  if (/^(y )?(tienen (alguna )?relacion|estan relacionad[oa]s|que relacion tienen|se relacionan)$/.test(n)) return 'relacion';
  return null;
}

/**
 * «¿Y el lote 2?», «¿y en Norte A?»: la pregunta anterior con otro lote. Devuelve la frase del lote nuevo o null.
 */
export function loteNuevoEnSeguimiento(mensaje: string): string | null {
  const m = /^¿?\s*y\s+(?:en |del |de |para |con )?(?:el |la )?((?:lote\s+\S+?)|(?:norte(?:\s+[ab])?)|(?:l\d))\s*\??$/i.exec(mensaje.trim());
  return m ? m[1].replace(/\?$/, '') : null;
}

/** Última oferta de la asistente ("¿Te cuento cómo prevenir…?" o "Si quieres, te explico…"), para responder a un "sí". */
export function ultimaPregunta(historial: Turno[]): string | null {
  const u = [...historial].reverse().find((t) => t.rol === 'asistente');
  if (!u) return null;
  const final = u.texto.trim().split(/\n+/).pop() ?? '';
  const m = /¿[^¿?]+\?\s*$/.exec(final) ?? /(?:^|[.!?]\s+)(Si quieres?,[^.!?]+[.!?]?)\s*$/.exec(final);
  return m ? (m[1] ?? m[0]).trim() : null;
}

/** Última pregunta "de verdad" del usuario (sin contar "sí", "¿por qué?", "más fácil" ni un número de menú). */
export function ultimaPreguntaReal(historial: Turno[]): string | null {
  for (const t of [...historial].reverse()) {
    if (t.rol !== 'usuario') continue;
    if (tipoSeguimiento(t.texto) || /^\s*\d{1,2}\s*$/.test(t.texto)) continue;
    return t.texto;
  }
  return null;
}

/** "¿por qué?" según lo que se acaba de decir: lecturas viejas, rangos o la entidad de la que se hablaba. */
export function preguntaDelPorQue(historial: Turno[], entidad: string | null): string | null {
  const u = [...historial].reverse().find((t) => t.rol === 'asistente')?.texto ?? '';
  if (/hace \d+ d[ií]as|sincroniza/.test(u)) return '¿Por qué no hay datos de hoy?';
  if (/rango configurado|lo ideal/.test(u)) return '¿Cuál es el rango ideal y quién cambia los rangos?';
  if (entidad) return `¿Por qué aparece ${entidad}?`;
  return ultimaPreguntaReal(historial);
}
