import { normalizar } from '../conocimiento/texto';
import { Borrador } from './borrador';
import { conArticulo, gramatica, unirLista } from './plan-comun';

/** reglas/ajustes/humanizador.json (todo opcional: sin archivo, el texto sale igual pero sin variantes). */
export interface AjustesHumanizador {
  max_palabras?: Record<string, number>;
  saludo?: string[];
  fuera_de_dominio?: string[];
  personal?: string[];
  /** Animal o persona enferma: fuera de tema con derivación al veterinario o al médico. */
  ajeno?: string[];
  fuera_de_tema?: string[];
  /** Compuerta: declaración personal, texto sin sentido e insultos (frases fijas sin datos). */
  declaracion?: string[];
  sin_sentido?: string[];
  groseria?: string[];
  otro_cultivo?: string[];
  inyeccion?: string[];
  despedida?: string[];
  cierres?: Record<string, string[]>;
  ofrecer_mas?: string[];
  aclaracion_intro?: string[];
  conectores?: Record<string, string>;
  a_tu?: [string, string][];
}

export interface Identidad {
  nombre?: string;
  presentacion?: string;
  trato?: 'tu' | 'usted';
}

/** Índice estable (no aleatorio) para elegir una variante: misma pregunta → misma variante; preguntas distintas varían. */
export function variante<T>(opciones: T[] | undefined, clave: string): T | undefined {
  if (!opciones?.length) return undefined;
  let h = 2166136261;
  for (const c of clave) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return opciones[Math.abs(h) % opciones.length];
}

const palabras = (t: string) => t.split(/\s+/).filter(Boolean).length;

/** "2 enfermedad(es)" → "2 enfermedades", "1 plaga(s)" → "1 plaga". */
export function plurales(t: string): string {
  const plural = (w: string, suf: string) => (suf === 'es' && /ión$/.test(w) ? `${w.slice(0, -3)}iones` : `${w}${suf}`);
  return t.replace(/\b(\d+) ([\wáéíóúñ]+)\((es|s)\)/gi, (_m, n: string, w: string, suf: string) => `${n} ${Number(n) === 1 ? w : plural(w, suf)}`).replace(/\(es\)|\(s\)/g, '');
}

/** Usted → tú con el mapa del archivo (solo frases concretas, para no cambiar el sentido). */
export function aplicarTrato(t: string, cfg: AjustesHumanizador, trato: string | undefined): string {
  if (trato !== 'tu') return t;
  let out = t;
  for (const [p, r] of cfg.a_tu ?? []) out = out.replace(new RegExp(p, 'g'), r);
  return out;
}

/** Minúscula inicial para unir elementos en una frase; respeta siglas (MIPE, EPP). */
function minusculaInicial(s: string): string {
  return s && !/^[A-ZÁÉÍÓÚÑ]{2}/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

/**
 * Convierte un bloque "Título:\n- a\n- b" (o "Título:\nPárrafo") en prosa: conector del título + elementos unidos
 * ("Los síntomas son manchas…, lesiones… y pudrición de frutos."). Si los elementos son frases largas, deja una lista
 * corta (máximo 4) sin título.
 */
export function bloqueAProsa(parte: string, conectores: Record<string, string> = {}): string {
  const lineas = parte.split('\n');
  const m = /^(.{2,80}?):\s*$/.exec(lineas[0].trim());
  if (!m || lineas.length < 2) return parte;
  const titulo = m[1].trim();
  let cuerpo = lineas.slice(1).filter((l) => l.trim());
  // Frases sueltas al final de una lista (p. ej. "Úselos solo con…"): van después, como párrafo aparte.
  let cola = '';
  while (cuerpo.length > 1 && !/^\s*[-•]\s/.test(cuerpo[cuerpo.length - 1]) && cuerpo.slice(0, -1).some((l) => /^\s*[-•]\s/.test(l))) {
    cola = `${cuerpo.pop()!.trim()} ${cola}`.trim();
  }
  if (cola) return `${bloqueAProsa([lineas[0], ...cuerpo].join('\n'), conectores)}\n\n${cola}`;
  const viñetas = cuerpo.filter((l) => /^\s*[-•]\s/.test(l));
  const conector = conectores[normalizar(titulo)];
  if (viñetas.length === cuerpo.length && viñetas.length) {
    const items = viñetas.map((l) => l.replace(/^\s*[-•]\s*/, '').replace(/\.$/, '').trim());
    // Preguntas: en una sola frase, sin viñetas (máximo 3).
    if (items.every((x) => x.endsWith('?'))) return `${titulo}: ${items.slice(0, 3).join(' ')}`;
    const largos = items.some((x) => palabras(x) > 18);
    if (largos) {
      const intro = conector != null ? (conector.endsWith(':') ? conector : `${conector}:`) : `${titulo}:`;
      return `${intro.trim()}\n${items.slice(0, 4).map((x) => `- ${x}.`).join('\n')}`.trim();
    }
    // Más de 4 elementos: dos frases cortas en vez de una enumeración larga.
    const todos = items.slice(0, 6).map((x, i) => (i === 0 && conector === '' ? x : minusculaInicial(x)));
    const lista = todos.length > 4 ? `${unirLista(todos.slice(0, 3))}. También ${unirLista(todos.slice(3))}` : unirLista(todos);
    if (conector === '') return `${lista}.`;
    if (conector?.endsWith(':')) return `${conector} ${lista}.`;
    return conector ? `${conector} ${lista}.` : `${titulo}: ${lista}.`;
  }
  const texto = cuerpo.join(' ').trim();
  if (conector === '') return texto;
  if (conector) return `${conector} ${minusculaInicial(texto)}`;
  return `${titulo}: ${texto}`;
}

/**
 * Une una introducción de una línea que termina en ":" con el bloque siguiente, quitando el conector repetido:
 * "Para prevenir la fumagina:" + "Como prevención: podas…" → "Para prevenir la fumagina: podas…".
 */
export function unirIntroducciones(partes: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    const sig = partes[i + 1];
    if (sig && !p.includes('\n') && p.trim().endsWith(':')) {
      const sinConector = sig.replace(/^[^:\n]{2,40}:\s*/, '');
      out.push(`${p.trim()}${sinConector.startsWith('-') ? '\n' : ' '}${sinConector}`);
      i++;
    } else out.push(p);
  }
  return out;
}

/**
 * Frases de más de ~28 palabras con «;» se parten en dos oraciones (estilo: frases cortas, un asunto por frase).
 * No toca listas numeradas ni paréntesis.
 */
export function partirFrasesLargas(t: string, max = 28): string {
  return t
    .split('\n')
    .map((linea) =>
      linea
        .split(/(?<=[.!?])\s+/)
        .map((o) => {
          if (o.split(/\s+/).length <= max || !o.includes('; ') || /\d\)\s/.test(o)) return o;
          return o
            .split(/;\s+/)
            .map((p, i, xs) => {
              const s = i === 0 ? p : p.charAt(0).toUpperCase() + p.slice(1);
              return i < xs.length - 1 ? `${s.replace(/[,:]$/, '')}.` : s;
            })
            .join(' ');
        })
        .join(' '),
    )
    .join('\n');
}

/** Limpieza de estilo común al redactor del sistema y a la salida del modelo. */
export function pulir(t: string, cfg: AjustesHumanizador, trato: string | undefined): string {
  return gramatica(
    aplicarTrato(
      partirFrasesLargas(plurales(t))
        // Sin negritas ni viñetas anidadas: el subpunto se une a su línea ("- Producto X; dosis: …").
        .replace(/\*\*([^*\n]+)\*\*/g, '$1')
        // Rangos numéricos "18–34 °C" / "25-28 °C" → "18 a 34 °C" (antes el guion largo se volvía coma: "18, 34").
        .replace(/(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)\s?[–—-]\s?(\d+(?:[.,]\d+)?)(?![\d/\p{L}])/gu, '$1 a $2')
        .replace(/(:?)\n[ \t]+[-•*]\s+([^\n]+)/g, (_m, dos: string, s: string) => {
          // Subpunto unido a su línea; no se pasa a minúscula un código ("T001-L1-…") ni una sigla.
          const t = /^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s;
          return `${dos ? ':' : ';'} ${t.replace(/\.$/, '')}`;
        })
        .replace(/\s+[—–]\s+/g, ', ')
        .replace(/ +\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim(),
      cfg,
      trato,
    ),
  );
}

export interface ResultadoHumanizado {
  texto: string;
  recortado: boolean;
}

/**
 * Redactor del sistema: arma la respuesta conversacional a partir del borrador. Se usa con el mock, cuando el modelo
 * no está disponible y como respaldo validado. Nunca recorta los avisos de seguridad ni las opciones de un menú.
 */
export function humanizar(b: Borrador, ajustes: Record<string, any>, clave: string): ResultadoHumanizado {
  const cfg: AjustesHumanizador = ajustes.humanizador ?? {};
  const id: Identidad = ajustes.identidad ?? {};
  const sust = (s: string) => s.replace(/\{nombre\}/g, id.nombre ?? '').replace(/\{presentacion\}/g, id.presentacion ?? '');
  const k = `${normalizar(clave)}|${b.intencion}|${b.aspecto ?? ''}`;
  const fin = (t: string, recortado = false) => ({ texto: pulir(sust(t), cfg, id.trato), recortado });

  // Respuestas fijas con variantes.
  if (b.fija) {
    const inyeccion = b.advertencias.some((a) => /reglas|fuentes externas/i.test(a));
    if (b.intencion === 'fuera_de_dominio' && inyeccion && cfg.inyeccion?.length) return fin(variante(cfg.inyeccion, k)!);
    // Temas personales: una frase amable, sin consejos, y vuelta al cultivo. Crisis: texto propio del borrador (ECU 911).
    if (b.intencion === 'fuera_de_dominio' && b.datosUsados.crisis) return fin(b.partes.join('\n\n'));
    if (b.intencion === 'fuera_de_dominio' && b.datosUsados.personal && cfg.personal?.length) return fin(variante(cfg.personal, k)!);
    if (b.intencion === 'fuera_de_dominio' && b.datosUsados.ajeno && cfg.ajeno?.length) return fin(variante(cfg.ajeno, k)!);
    // Un tema reconocible que no manejo (precio, sabor…): la frase lo nombra.
    const tema = b.datosUsados.tema_ajeno as string | undefined;
    if (b.intencion === 'fuera_de_dominio' && tema && cfg.fuera_de_tema?.length) return fin(variante(cfg.fuera_de_tema, k)!.replace('{tema}', tema));
    // Rechazos de la compuerta (declaración personal, texto sin sentido, insulto): su propia frase fija.
    const rechazo = b.datosUsados.compuerta_rechazo as 'declaracion' | 'sin_sentido' | 'groseria' | 'otro_cultivo' | undefined;
    if (b.intencion === 'fuera_de_dominio' && rechazo && cfg[rechazo]?.length) return fin(variante(cfg[rechazo], k)!);
    const fijas: Record<string, string[] | undefined> = { saludo: cfg.saludo, fuera_de_dominio: cfg.fuera_de_dominio, cierre: cfg.despedida };
    const v = variante(fijas[b.intencion], k);
    if (v) return fin(v);
    return fin(b.partes.join('\n\n'));
  }

  // Contenido: cada parte en prosa, hasta el presupuesto de palabras (lo primero siempre entra).
  // "Explícamelo más fácil": solo lo esencial.
  const tope = b.datosUsados.sencillo
    ? (cfg.max_palabras?.sencillo ?? 50)
    : typeof b.datosUsados.tope === 'number'
      ? b.datosUsados.tope
      : ((b.aspecto ? cfg.max_palabras?.[b.aspecto] : undefined) ?? cfg.max_palabras?.[b.intencion] ?? cfg.max_palabras?.por_defecto ?? 90);
  const partes = unirIntroducciones(b.partes.map((p) => bloqueAProsa(p, cfg.conectores)).filter((p) => p.trim()));
  const dentro: string[] = [];
  let usadas = 0;
  let recortado = false;
  // En una aclaración, la última parte son las preguntas: nunca se recortan.
  const protegida = b.datosUsados.aclaracion ? partes.length - 1 : -1;
  // Frases que nunca se recortan (p. ej. «conviene que lo revise el ingeniero» en un diagnóstico).
  const fijas = new Set<string>(((b.datosUsados.protegidas ?? []) as string[]).map((x) => bloqueAProsa(x, cfg.conectores)));
  for (const [i, p] of partes.entries()) {
    const n = palabras(p);
    // Una vez que algo no cabe, lo que sigue tampoco entra (salvo lo protegido): así no queda «También podría ser…»
    // sin la primera opción.
    if (b.menu || i === protegida || fijas.has(p) || !dentro.length || (!recortado && usadas + n <= tope)) {
      dentro.push(p);
      usadas += n;
    } else recortado = true;
  }

  // Avisos de seguridad y datos faltantes: siempre, como frases normales.
  const avisos = [...new Set([...b.advertencias, ...b.limitaciones])].filter((a) => !dentro.some((d) => d.includes(a)));
  const out = [...dentro];
  if (avisos.length) out.push(avisos.join(' '));
  if (b.menu && b.sugerencias.length) out.push(b.sugerencias.map((s, i) => `${i + 1}. ${s}`).join('\n'));

  // Cierre: ofrecer ampliar si se recortó; si no, una variante del cierre de la intención.
  const clavesCierre = [b.aspecto, b.intencion].filter(Boolean) as string[];
  // Una aclaración ya termina en pregunta: no lleva otro cierre.
  const esAclaracion = !!b.datosUsados.aclaracion;
  // Un cierre propio del planificador (p. ej. "sin sensores: ¿revisamos el estado del lote?") manda sobre las variantes.
  const genericos = Object.values((ajustes.respuestas?.cierres ?? {}) as Record<string, string>);
  const propio = !!b.cierre && !genericos.includes(b.cierre);
  // Si la respuesta anterior ya terminó en pregunta, esta cierra sin pregunta (o sin cierre): no siempre «¿Quieres que…?».
  const sinPregunta = (xs: string[] | undefined) => (b.datosUsados.evitarPregunta ? xs?.filter((x) => !x.trim().endsWith('?')) : xs);
  const generico = clavesCierre.map((c) => variante(sinPregunta(cfg.cierres?.[c]), k)).find(Boolean);
  const cierre = esAclaracion || propio
    ? (b.cierre ?? undefined)
    : recortado
      ? variante(sinPregunta(cfg.ofrecer_mas), k)
      : b.sinCierre
        ? undefined
        : (generico ?? (b.datosUsados.evitarPregunta ? undefined : (b.cierre ?? undefined)));
  if (cierre && !b.menu) {
    out.push(
      cierre
        .replace(/\{la_entidad\}/g, b.entidad ? conArticulo(b.entidad.nombre) : 'el problema')
        .replace(/\{entidad\}/g, b.entidad?.nombre ?? '')
        .replace(/\{lote\}/g, b.lote?.nombre ?? 'el lote'),
    );
  }
  return fin(out.filter(Boolean).join('\n\n'), recortado);
}
