import { esVacia, normalizar } from '../conocimiento/texto';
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

/**
 * Pregunta de seguimiento SIN SUJETO: «¿pero qué puede ser o qué podría hacer?», «¿y qué le echo?», «¿a qué se debe?».
 * No nombra nada: se refiere a lo que se venía hablando. Antes, si la respuesta anterior no terminaba en una pregunta,
 * la compuerta no veía términos del cultivo y respondía «De eso no sé mucho; lo mío es la guanábana».
 * 'diagnostico' = qué es o qué puede ser; 'accion' = qué hacer; 'ambos' = las dos cosas.
 */
export type SinSujeto = 'diagnostico' | 'accion' | 'ambos';

const DIAGNOSTICO =
  /\b(que|q) (puede|podria|pudiera|sera|seria|es|era|tiene|tendra|le pasa|le esta pasando|le paso)( ser| eso| esto)?\b|\ba que se debe\b|\bde que (es|sera|seria)\b|\bpor que (le )?pasa\b|\bque (cosa|enfermedad|plaga|bicho) (es|sera|seria|puede ser|podria ser)\b/;
const ACCION =
  /\b(que|q) (puedo|podria|debo|deberia|tengo que|hay que|se puede|se podria|se debe|podemos|debemos) hacer\b|\b(que|q) (hago|hacemos|le (echo|hecho|pongo|aplico|doy|pongo))\b|\bcomo (lo|la|los|las|se) (controlo|trato|curo|combato|quito|elimino|arreglo|soluciono|maneja|controla|trata|cura|combate|quita|elimina)\b|\b(que|q) (me )?recomienda(s|n)?\b|\b(alguna|que) solucion\b|\bcomo (lo |la )?(soluciono|arreglo|curo)\b/;

/** Palabras de relleno que puede traer un seguimiento sin sujeto sin cambiar de tema. */
const RELLENO = new Set('pero entonces bueno ok okey ya ahora eso esto esa ese ahi alli aqui mejor ser hacer puede podria pudiera puedo debo deberia tengo hay sera seria tiene pasa pasando paso echo hecho pongo aplico doy cosa caso hago hacemos recomiendas recomienda recomiendan solucion alguna algo entonces osea dime digame sabes sabe crees cree usted tu'.split(' '));

/**
 * [permitida] dice si una palabra que sobra es del cultivo («¿qué puede ser lo de las hojas?»): se admite. Cualquier otra
 * palabra que sobre («¿qué puedo hacer con mi novio?») hace que no sea un seguimiento: es otra pregunta.
 */
export function seguimientoSinSujeto(mensaje: string, permitida: (palabra: string) => boolean = () => false): SinSujeto | null {
  const n = normalizar(mensaje);
  if (!n || n.split(' ').length > 14) return null;
  const d = DIAGNOSTICO.test(n);
  const a = ACCION.test(n);
  if (!d && !a) return null;
  const resto = n
    .replace(new RegExp(DIAGNOSTICO.source, 'g'), ' ')
    .replace(new RegExp(ACCION.source, 'g'), ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !esVacia(w) && !RELLENO.has(w) && !/^(que|q|o|y|a|al|lo|la|le|las|los|de|del|me|se)$/.test(w) && !permitida(w));
  if (resto.length) return null;
  return d && a ? 'ambos' : d ? 'diagnostico' : 'accion';
}

/**
 * El tema de la conversación para un seguimiento sin sujeto: los últimos mensajes del usuario (hasta 3, del más antiguo
 * al más reciente). Las respuestas cortas a una aclaración («hojas», «están como quemadas») se juntan con la pregunta
 * del cultivo que las originó, y ahí se para. Null si en esos mensajes no hay nada del cultivo.
 */
export function temaDeConversacion(historial: Turno[], delCultivo: (texto: string) => boolean): string | null {
  const juntos: string[] = [];
  let hayCultivo = false;
  for (const t of [...historial].reverse()) {
    if (t.rol !== 'usuario') continue;
    if (tipoSeguimiento(t.texto) || /^\s*\d{1,2}\s*$/.test(t.texto)) continue;
    // Otro seguimiento sin sujeto anterior («¿y qué hago?») no es el tema; «¿qué es la antracnosis?» sí lo es.
    if (seguimientoSinSujeto(t.texto) && !delCultivo(t.texto)) continue;
    const corta = normalizar(t.texto).split(' ').length <= 4;
    const cultivo = delCultivo(t.texto);
    if (!corta && !cultivo) break; // una pregunta larga de otra cosa: ahí empieza otro tema
    juntos.unshift(t.texto.trim().replace(/[.?¿!\s]+$/, '').replace(/^¿\s*/, ''));
    hayCultivo ||= cultivo;
    if (cultivo && !corta) break; // la pregunta que abrió el tema
    if (juntos.length >= 3) break;
  }
  return hayCultivo ? juntos.join('. ') : null;
}
