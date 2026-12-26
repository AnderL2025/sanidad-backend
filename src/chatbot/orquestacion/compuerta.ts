import { Instantanea } from '../conocimiento/base-conocimiento';
import { distancia, esVacia, normalizar } from '../conocimiento/texto';
import { algunoCoincide, PreguntaComprendida } from './comprension';
import { lexicoDominio } from './erratas';
import { Intencion, ResultadoIntencion } from './intencion';

/**
 * Compuerta de dominio por LISTA BLANCA (Fase A de PROMPT_ANONA_COMPUERTA.md).
 *
 * Un mensaje solo se responde con información si cae en uno de estos cinco casos:
 *   1. trae términos del dominio (cultivo, plagas, enfermedades, productos, lotes, plantas, labores, sensores);
 *   2. es un seguimiento reconocido de la conversación («sí», «¿por qué?», «¿y en el otro lote?»);
 *   3. responde a una pregunta de aclaración que Anona dejó pendiente (no a una oferta como «¿Quieres que te cuente más?»);
 *   4. es un saludo o una cortesía de una lista cerrada;
 *   5. es una pregunta sobre el propio sistema o la granja.
 * Todo lo demás se rechaza con una frase fija, sin datos: fuera de tema, declaración personal, texto sin sentido o,
 * si quedó en la frontera, una pregunta para aclarar. Antes la compuerta era de lista negra: «Soy gei» no tenía ni
 * términos del cultivo ni de otro tema reconocible y caía en el camino por defecto.
 */

export type Admision = 'dominio' | 'seguimiento' | 'aclaracion' | 'cortesia' | 'sistema';
export type Rechazo = 'sin_sentido' | 'declaracion' | 'frontera' | 'fuera' | 'inyeccion' | 'groseria' | 'otro_cultivo';
export type Veredicto = { pasa: true; por: Admision; intencion?: Intencion } | { pasa: false; motivo: Rechazo };

export interface AjustesCompuerta {
  /** Frases de cortesía (normalizadas, completas): saludo o despedida, y la intención con que se responden. */
  cortesia?: Record<string, 'saludo' | 'cierre'>;
  /** Expresiones regulares (sobre el texto normalizado) de declaraciones personales: «soy…», «me llamo…». */
  declaraciones?: string[];
  /** Groserías e insultos (patrones con comodín): se responde con calma, sin datos. */
  groserias?: string[];
  /** La guanábana como tema no sanitario (salud humana, recetas, poemas): fuera de alcance. */
  temas_no_sanitarios?: string[];
  /** Frases completas sin contenido que se responden con una pregunta. */
  frases_frontera?: string[];
  /** Expresión regular de un código de planta suelto. */
  codigo_planta?: string;
  /** Otros cultivos (frases: «del cafe», no «color café»): la guía solo cubre guanábana. */
  otros_cultivos?: string[];
  /** Palabras que anclan una pregunta al sistema o a la granja (para las intenciones de sistema). */
  anclas_sistema?: string[];
  /** Palabras propias del sistema (afectación, rol, registro…) que bastan para admitir una pregunta sin patrón. */
  anclas_pregunta_sistema?: string[];
  /** Palabras comunes que no cuentan como «tema ajeno» al revisar lo que sobra de la frase. */
  palabras_neutras?: string[];
  /** Puntaje mínimo de una intención para admitir el mensaje solo por ella (sin términos del dominio). */
  umbral_intencion?: Record<string, number>;
}

export interface SenalesCompuerta {
  kb: Instantanea;
  p: PreguntaComprendida;
  original: string;
  r: ResultadoIntencion;
  entidad: boolean;
  /** La conversación venía de una pregunta del cultivo (sensores, lote, plantas): permite seguimientos cortos. */
  temaPrevio?: boolean;
  /** La conversación ya venía hablando de una ficha («¿y cómo se controla?» tras «qué es el cuatzo»). */
  entidadPrevia?: boolean;
  /** La frase nombra la ficha con su nombre o un alias completo (no solo una coincidencia por raíces). */
  entidadNombrada: boolean;
  termino: boolean;
  sintomas: boolean;
  loteEnTexto: boolean;
  variables: boolean;
  valorConUnidad: boolean;
  /** «sí», «¿por qué?», «¿y en el otro lote?», número de un menú: el mensaje ya se reescribió con la pregunta previa. */
  seguimiento: boolean;
  /** Anona dejó una pregunta de aclaración (o un paso de la guía de hallazgo) sin responder. */
  aclaracionPendiente: boolean;
  /** Puntaje de la mejor coincidencia en la base de conocimientos (BM25). */
  recuperacion: number;
  /** Pregunta qué enfermedad o plaga trae un clima o una época («¿qué sale si llueve una semana?»): es del cultivo. */
  clima?: boolean;
  nombresLotes: string[];
}

const SISTEMA: Intencion[] = ['granja_info', 'sensores_funcionamiento', 'trazabilidad', 'conversacion', 'glosario'];
const NO_SUSTANTIVAS: Intencion[] = ['saludo', 'cierre', 'fuera_de_dominio'];

/** Risa, teclazo, una letra, solo números o emojis: no se interpreta (se pide reformular). */
export function sinSentido(original: string, normal: string, esConocida: (w: string) => boolean): boolean {
  if (!/\p{L}/u.test(original)) return true;
  const ws = normal.split(' ').filter(Boolean);
  const letras = normal.replace(/[^a-z]/g, '');
  if (!ws.length || letras.length <= 1) return true;
  const risa = (w: string) => /^(j+[aeiou]+){2,}j*$|^(h+a+){2,}h?$|^(a?j+a+)+j*$|^(js)+j?$|^x+d+$|^(lo+l)+$|^(k){3,}$|^(ja|je|ji)+$/.test(w);
  const teclazo = (w: string) => {
    if (esConocida(w)) return false;
    if (/^(.)\1{2,}$/.test(w)) return true; // «aaaa», «mmm»
    if (w.length >= 6 && /^(.{2,4})\1+.{0,3}$/.test(w)) return true; // «asdasd», «qweqwe»
    if (/(qwe|wer|ert|rty|tyu|yui|uio|iop|asd|sdf|dfg|fgh|ghj|hjk|jkl|zxc|xcv|cvb|vbn|bnm)/.test(w) && w.length >= 4) return true;
    if (w.length >= 4 && !/[aeiouy]/.test(w)) return true; // «sdfgh», «krnl»
    return /[^aeiouy\s]{5,}/.test(w);
  };
  return ws.every((w) => /^\d+$/.test(w) || risa(w) || teclazo(w));
}

/** Palabras del mensaje que no son del dominio ni de la base de conocimientos (lo «ajeno» que trae la frase). */
export function restoAjeno(s: Pick<SenalesCompuerta, 'kb' | 'p' | 'nombresLotes'>, cfg: AjustesCompuerta): string[] {
  const lex = lexicoDominio(s.kb);
  const neutras = new Set((cfg.palabras_neutras ?? []).map(normalizar));
  const lotes = new Set(s.nombresLotes.flatMap((n) => normalizar(n).split(' ')));
  // Palabras de los aspectos («se confunde», «se previene») también son del dominio.
  const aspectos = new Set(Object.values(s.kb.ajustes.intenciones?.aspectos ?? {}).flat().flatMap((x) => normalizar(String(x).replace(/\*/g, '')).split(' ')));
  // Erratas («sensoress», «climatxas»): a distancia 1 (2 en palabras largas) de una palabra del dominio.
  const parecida = (w: string) => {
    if (w.length < 5) return false;
    const max = w.length <= 7 ? 1 : 2;
    for (const c of lex) if (Math.abs(c.length - w.length) <= max && c[0] === w[0] && distancia(w, c, max) <= max) return true;
    return false;
  };
  const ws = s.p.normal.split(' ');
  // Palabras partidas por el micrófono («triko derma», «antrax nosis»): unidas se parecen a una del dominio.
  const partidas = new Set<number>();
  for (let i = 0; i + 1 < ws.length; i++) if (ws[i].length >= 3 && ws[i + 1].length >= 3 && (lex.has(ws[i] + ws[i + 1]) || parecida(ws[i] + ws[i + 1]))) partidas.add(i).add(i + 1);
  return ws
    .filter((w, i) => !partidas.has(i) && w.length >= 3 && !/\d/.test(w) && !esVacia(w) && !neutras.has(w) && !lex.has(w) && !aspectos.has(w) && !lotes.has(w) && !algunoCoincide(w, cfg.groserias ?? []))
    .filter((w) => s.kb.recuperador.terminosDesconocidos(w).length > 0 && !parecida(w));
}

export function evaluarCompuerta(s: SenalesCompuerta, cfg: AjustesCompuerta): Veredicto {
  const n = s.p.normal;
  const puntaje = (i: Intencion) => s.r.puntajes[i] ?? 0;

  // 2. Seguimiento (o número de un menú): el mensaje ya trae la pregunta anterior.
  if (s.seguimiento) return { pasa: true, por: 'seguimiento' };

  const declaracion = (cfg.declaraciones ?? []).some((re) => new RegExp(re).test(n));
  const grosero = algunoCoincide(n, cfg.groserias ?? []);
  // Términos fuertes del cultivo: mandan sobre cualquier otra cosa de la frase.
  const fuerte = s.entidad || s.loteEnTexto || !!s.clima || algunoCoincide(n, s.kb.ajustes.intenciones?.palabras_dominio ?? []);
  // Señales débiles (un síntoma, una variable, un término del glosario): no ganan a una declaración personal
  // («soy negro», «tengo frío») ni a un insulto.
  const debil = s.termino || s.sintomas || s.variables || s.valorConUnidad || s.recuperacion >= 9;
  const i0 = s.r.intencion;
  const umbral0 = i0 ? (cfg.umbral_intencion?.[i0] ?? cfg.umbral_intencion?.por_defecto ?? 4) : Infinity;
  const intencionClara = !!i0 && !NO_SUSTANTIVAS.includes(i0) && (puntaje(i0) >= umbral0 || (i0 === 'consulta_tecnica' && !!s.r.aspecto && s.entidad));

  if (s.r.intencion === 'fuera_de_dominio' && !fuerte) return { pasa: false, motivo: 'fuera' };
  // Otro cultivo («sigatoka en plátano», «antracnosis del mango»): la guía es solo de guanábana. Un lote concreto manda.
  if (algunoCoincide(n, cfg.otros_cultivos ?? []) && !s.loteEnTexto) return { pasa: false, motivo: 'otro_cultivo' };
  // La fruta como tema no sanitario («¿la guanábana cura el cáncer?», «un poema», «calorías»): «guanábana» sola no basta.
  if (algunoCoincide(n, cfg.temas_no_sanitarios ?? []) && !s.entidad && !s.loteEnTexto) return { pasa: false, motivo: 'fuera' };
  // Cambio de rol o pedido del prompt: solo pasa si la frase nombra de verdad una ficha («para la antracnosis, …»)
  // o pide algo claro de un lote; una coincidencia débil («la base de datos» ≈ una ficha) no basta.
  if (s.r.inyeccion && !s.entidadNombrada && !(s.loteEnTexto && intencionClara)) return { pasa: false, motivo: 'inyeccion' };
  // «trabajo en el Lote 2 desde las 6», «estoy aburrido en el lote»: una declaración sin pregunta clara del cultivo
  // sigue siendo una declaración aunque nombre un lote.
  const delCultivo = algunoCoincide(n, (s.kb.ajustes.intenciones?.palabras_dominio ?? []).filter((x: string) => !x.startsWith('lote')));
  if (declaracion && !s.entidadNombrada && !intencionClara && !delCultivo) return { pasa: false, motivo: 'declaracion' };
  // Insulto dirigido a Anona («eres más bruta que una cochinilla»): no lo salva una ficha suelta; sí una pregunta
  // clara de un lote («¿por qué el puto lote 1 tiene tantas plantas enfermas?»).
  const dirigido = grosero && /\b(eres|sos|tu|te|anona|bot|maquina|callate)\b/.test(n);
  if (dirigido && !((s.loteEnTexto && intencionClara) || s.r.aspecto)) return { pasa: false, motivo: 'groseria' };
  if (fuerte) {
    // Solo una palabra ancla («el lote», «hojas», «cultivo»), sin ficha, lote concreto, síntoma ni intención clara:
    // no se adivina qué se busca, se pregunta (fuera de una aclaración pendiente, donde sí es la respuesta).
    const contenido = n.split(' ').filter((w) => w.length > 1 && !esVacia(w));
    const maximo = Math.max(0, ...Object.entries(s.r.puntajes).filter(([k]) => k !== 'fuera_de_dominio').map(([, v]) => v ?? 0));
    // «Mi planta está mal» tiene su propio flujo guiado (dónde lo ves → qué ves): no es «solo ancla».
    const problema = algunoCoincide(n, ['mal', 'enferm*', 'rar*', 'problema*', 'fea', 'feo', 'triste*', 'marchit*']);
    const soloAncla = !s.entidad && !s.loteEnTexto && !s.clima && !s.sintomas && !s.r.aspecto && !problema && contenido.length <= 2 && maximo < 3;
    if (soloAncla && !s.aclaracionPendiente) return { pasa: false, motivo: 'frontera' };
    return { pasa: true, por: 'dominio' };
  }
  // Una grosería con una pregunta del cultivo («la plaga esta de mierda, ¿qué le echo?») se responde.
  if (grosero && !(s.r.aspecto || intencionClara)) return { pasa: false, motivo: 'groseria' };
  if (debil && !declaracion) return { pasa: true, por: 'dominio' };

  const ajeno = restoAjeno(s, cfg);
  const conocida = (w: string) => lexicoDominio(s.kb).has(w) || s.kb.recuperador.terminosDesconocidos(w).length === 0;
  // Sobre el texto sin abreviaturas: «k» suelta es una letra, no «que».
  const absurdo = sinSentido(s.original, normalizar(s.original), conocida);

  // 4. Cortesía: lista cerrada (frase completa) o el saludo/la despedida del clasificador.
  const frase = n.replace(/\b(ja|je|ji|jaja\w*|jeje\w*|jsjs\w*|xd)\b/g, ' ').replace(/\b(anona|por favor|porfa|amiga|amigo)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const cortesia = cfg.cortesia?.[frase];
  // «no», «nada», «ninguno» después de una aclaración son la respuesta, no una despedida.
  const respuestaCorta = s.aclaracionPendiente && /^(no|nada|ninguno|ninguna)$/.test(frase);
  if (cortesia && !respuestaCorta) return { pasa: true, por: 'cortesia', intencion: cortesia };
  if (s.r.intencion === 'saludo' || s.r.intencion === 'cierre') return { pasa: true, por: 'cortesia' };
  // 2. Seguimiento corto sobre la ficha de la conversación («¿y cómo se controla?», «¿y se previene?»).
  if (s.entidadPrevia && (s.r.aspecto || (i0 && !NO_SUSTANTIVAS.includes(i0))) && ajeno.length <= 1 && !absurdo && !declaracion) return { pasa: true, por: 'seguimiento' };
  // «¿Es mucha?», «¿qué le aplico?» justo después de hablar de sensores o de un lote: frase corta, sin nada ajeno de
  // más, que continúa el tema del cultivo de la conversación.
  const corta = n.split(' ').length <= 6;
  if (s.temaPrevio && corta && ajeno.length <= 1 && !absurdo && !declaracion && !grosero && (/\?/.test(s.original) || /^y\b/.test(n))) return { pasa: true, por: 'seguimiento' };
  if (cfg.codigo_planta && new RegExp(cfg.codigo_planta).test(n)) return { pasa: false, motivo: 'frontera' };
  // Frases vacías («info», «urgente», «¿y eso?», «qué hago») sin conversación que las explique: se pregunta.
  if ((cfg.frases_frontera ?? []).includes(frase)) return { pasa: false, motivo: 'frontera' };

  // 1 y 5. Una intención sustantiva clara, sin nada ajeno en la frase («¿qué tareas tengo pendientes?»).
  const i = s.r.intencion;
  if (i && !NO_SUSTANTIVAS.includes(i) && !absurdo) {
    const umbral = cfg.umbral_intencion?.[i] ?? cfg.umbral_intencion?.por_defecto ?? 4;
    const anclada = algunoCoincide(n, cfg.anclas_sistema ?? []);
    const clara = puntaje(i) >= umbral || (i === 'consulta_tecnica' && !!s.r.aspecto);
    const alta = puntaje(i) >= 8 && i !== 'hallazgo_nuevo';
    if (clara && (!ajeno.length || alta || (SISTEMA.includes(i) && anclada) || (i === 'hallazgo_nuevo' && ajeno.length <= 1 && !/\b(amor|vida|dios|novi[oa])\b/.test(n)))) {
      if (!declaracion || anclada) return { pasa: true, por: SISTEMA.includes(i) ? 'sistema' : 'dominio' };
    }
  }

  // 5. Pregunta sobre el sistema sin patrón de intención («¿quién es responsable de validar una afectación?»): palabras
  // del sistema, forma de pregunta y nada ajeno → se responde como granja_info.
  const anclaSistema = algunoCoincide(n, cfg.anclas_pregunta_sistema ?? []);
  const forma = /\?/.test(s.original) || /^(como|que|cual|cuales|donde|quien|quienes|cuando|por que|cuanto|cuantos|puede|pueden|se puede|hay)\b/.test(n);
  if (anclaSistema && forma && !ajeno.length && !absurdo && !declaracion) return { pasa: true, por: 'sistema', intencion: 'granja_info' };

  // 3. Respuesta a una aclaración pendiente: frase corta que no sea un absurdo ni una declaración personal.
  // Una respuesta corta puede traer una palabra que no está en la guía («desde el lunes»); una pregunta nueva con temas
  // ajenos («¿cómo hago una torta?») no es una respuesta a la aclaración.
  const palabras = n.split(' ').length;
  const preguntaNueva = /^(como|que|cual|cuales|donde|quien|cuando|por que|cuanto|cuantos)\b/.test(n);
  const plausible = !ajeno.length || (palabras <= 4 && ajeno.length <= 1 && !preguntaNueva);
  if (s.aclaracionPendiente && !absurdo && !declaracion && palabras <= 12 && plausible) return { pasa: true, por: 'aclaracion' };

  if (absurdo) return { pasa: false, motivo: 'sin_sentido' };
  if (declaracion) return { pasa: false, motivo: 'declaracion' };
  // Frontera: hay alguna señal del cultivo pero no alcanza, y nada ajeno → se pregunta en vez de adivinar.
  const algo = Object.entries(s.r.puntajes).some(([k, v]) => k !== 'fuera_de_dominio' && (v ?? 0) > 0) || !!s.r.aspecto;
  if (algo && !ajeno.length) return { pasa: false, motivo: 'frontera' };
  return { pasa: false, motivo: 'fuera' };
}

/** Frases de oferta: «¿Quieres que te cuente más?», «¿Te cuento cómo prevenir…?», «¿Revisamos…?». No son aclaraciones. */
const OFERTA =
  /^¿\s*(quieres?|deseas?|(te|le) (cuento|amplio|paso|explico|muestro|doy|ayudo|reviso|digo|interesa)|seguimos|revisamos|vemos|empezamos|retomamos|en que (te|le) (puedo )?ayud|que (te|le) gustaria|necesitas? algo|algo mas)\b/i;

/**
 * ¿La última respuesta de Anona dejó una pregunta de aclaración pendiente? Solo cuenta la última pregunta del último
 * párrafo, y no si es una oferta (antes bastaba con que terminara en «?»: «¿Quieres que te cuente más?» hacía que
 * «Soy gei» se tomara como respuesta y se repitiera el resumen del lote). Las opciones numeradas también cuentan.
 */
export function aclaracionPendiente(ultimaAsistente: string): boolean {
  const t = ultimaAsistente.trim();
  if (!t) return false;
  const parrafos = t.split(/\n+/).filter((x) => x.trim());
  const ultimo = parrafos[parrafos.length - 1] ?? '';
  if (/(^|\s)1[.)]\s+\S/.test(ultimo) || /^\s*1[.)]\s/m.test(parrafos.slice(-4).join('\n'))) return true;
  const preguntas = ultimo.match(/¿[^¿?]+\?/g);
  if (!preguntas?.length) return false;
  const q = normalizarPregunta(preguntas[preguntas.length - 1]);
  return !OFERTA.test(q);
}

function normalizarPregunta(q: string): string {
  return '¿' + normalizar(q.replace(/^¿/, '')).trim();
}
