import { Instantanea } from '../conocimiento/base-conocimiento';
import { buscarEntidades } from '../conocimiento/lexico';
import { normalizar } from '../conocimiento/texto';
import { Borrador } from './borrador';

export interface ResultadoRegla {
  regla: string;
  cumple: boolean;
  detalle?: string;
}

/** Números que aparecen en un texto (0,5 = 0.5; fechas 26/10/2026 → 26, 10, 2026). */
export function numeros(t: string): string[] {
  return (t.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => String(Number(n.replace(',', '.'))));
}

/** Fragmentos del texto que coinciden con alguno de los patrones (expresiones regulares, multilínea, sin mayúsculas). */
export function patronesEn(texto: string, patrones: string[] | undefined): string[] {
  const out: string[] = [];
  for (const p of patrones ?? []) {
    const m = new RegExp(p, 'im').exec(texto);
    if (m) out.push(m[0].trim() || p);
  }
  return out;
}

const cacheKb = new WeakMap<object, string>();

/** Todo el texto de la base de conocimientos, normalizado (una vez por instantánea). */
function textoNormalizadoKb(kb: Instantanea): string {
  let t = cacheKb.get(kb);
  if (t == null) {
    t = normalizar([...kb.textos.values()].join(' \n '));
    cacheKb.set(kb, t);
  }
  return t;
}

function oraciones(t: string): string[] {
  return t.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

/**
 * Reglas que se revisan en cada respuesta antes de entregarla (reglas/ajustes/validacion.json).
 * Devuelve una lista de reglas cumplidas o falladas; si alguna falla se regenera una vez.
 */
export function validarRespuesta(kb: Instantanea, b: Borrador, respuesta: string, contexto: string, productosRegistrados: string[]): ResultadoRegla[] {
  const v = kb.ajustes.validacion ?? {};
  const n = normalizar(respuesta);
  const res: ResultadoRegla[] = [];
  const lista = (x: string[] | undefined) => (x ?? []).map((p) => normalizar(p));

  // 1. Productos: solo los registrados (KB o base de datos). Se buscan palabras con forma de ingrediente activo.
  const permitidos = normalizar([...kb.entidades.filter((e) => e.tipo === 'PRODUCTO').flatMap((e) => [e.nombreCompleto, ...e.alias]), ...productosRegistrados, contexto].join(' '));
  const sufijos = lista(v.sufijos_ingrediente_activo);
  const sospechosos = [...new Set(n.split(' ').filter((w) => w.length >= 6 && sufijos.some((s) => w.endsWith(s))))];
  const ajenos = sospechosos.filter((w) => !permitidos.includes(w) && kb.recuperador.terminosDesconocidos(w).length > 0);
  res.push({ regla: 'productos_registrados', cumple: ajenos.length === 0, detalle: ajenos.length ? `menciona productos que no están en la base: ${ajenos.join(', ')}` : undefined });

  // 1b. Productos prohibidos: solo para advertir.
  const advert = lista(v.palabras_advertencia);
  const malUsados: string[] = [];
  for (const r of (v.productos_restringidos ?? []) as { nombre: string }[]) {
    const rn = normalizar(r.nombre);
    const os = oraciones(respuesta);
    os.forEach((o, i) => {
      // La advertencia puede venir en la misma oración o en la siguiente ("…los menciona. Sin embargo, están prohibidos").
      const ventana = normalizar(o + ' ' + (os[i + 1] ?? ''));
      if (normalizar(o).includes(rn) && !advert.some((a) => ventana.includes(a))) malUsados.push(r.nombre);
    });
  }
  res.push({ regla: 'prohibidos_solo_advertencia', cumple: malUsados.length === 0, detalle: malUsados.length ? `nombra ${[...new Set(malUsados)].join(', ')} sin advertir que está prohibido` : undefined });

  // 2. No afirmar una enfermedad o plaga solo por sensores.
  if (b.intencion === 'sensores' || b.intencion === 'riesgo') {
    const cautela = lista(v.palabras_cautela);
    const afirma = lista(v.afirmaciones_presencia);
    const malas: string[] = [];
    for (const o of oraciones(respuesta)) {
      const on = ` ${normalizar(o)} `;
      const ents = buscarEntidades(o, kb.entidades, ['ENFERMEDAD', 'PLAGA']).filter((e) => !b.registradas.some((r) => normalizar(r) === normalizar(e.nombre)));
      if (ents.length && afirma.some((a) => on.includes(` ${a}`)) && !cautela.some((c) => on.includes(c))) malas.push(o);
    }
    res.push({ regla: 'sin_diagnostico_por_sensores', cumple: malas.length === 0, detalle: malas.length ? `afirma una enfermedad solo por sensores: "${malas[0]}"` : undefined });
    // Si habla de riesgo a partir de las lecturas, debe aclarar que no confirman una enfermedad (pedido expreso del usuario).
    if (/riesgo (moderado|alto|bajo|de enfermedades)|(aumenta|incrementa)n? (el|la probabilidad|el riesgo)|indican? un riesgo|hay (un )?riesgo/.test(n)) {
      const aclara = /no (se )?(confirma|confirman|permite confirmar|permiten confirmar|significa que (haya|exista)|indica que (haya|exista)|se puede confirmar|es posible confirmar|basta|bastan)|para confirmar(la|lo)? hay que (revisar|inspeccionar)/.test(n);
      res.push({ regla: 'sensores_no_confirman', cumple: aclara, detalle: aclara ? undefined : 'habla de riesgo por sensores sin aclarar que las lecturas no confirman ninguna enfermedad' });
    }
  }

  // 2b. Sensores: solo lo que de verdad se mide (verificado contra la BD): nada de humedad relativa medida, promedios
  // generales de la granja ni lecturas de luminosidad.
  const falsas = patronesEn(respuesta, v.afirmaciones_sensores_falsas);
  res.push({ regla: 'sensores_solo_lo_medido', cumple: !falsas.length, detalle: falsas.length ? `afirma algo de los sensores que no es cierto: "${falsas[0]}"` : undefined });

  // 2c. Medidas de manejo (riego, sombra, coberturas…): cada una debe estar en el material entregado (Fase 5 del pulido 2:
  // «riego por aspersión en las horas calurosas» y «sombra parcial» no están en la base de conocimientos).
  const textoKb = textoNormalizadoKb(kb);
  const medidas = new Set<string>();
  for (const p of (v.medidas_manejo ?? []) as string[]) {
    const re = new RegExp(p, 'gimu');
    for (const m of respuesta.matchAll(re)) if (!textoKb.includes(normalizar(m[0]))) medidas.add(m[0].trim());
  }
  res.push({ regla: 'medidas_respaldadas', cumple: !medidas.size, detalle: medidas.size ? `recomienda medidas que no están en la base de conocimientos: ${[...medidas].join(', ')}` : undefined });

  // 2d. Códigos de planta solo si el usuario los pidió (estado general sin «¿cuáles?»): muestra del modelo real, A01.
  const codigosPermitidos = new Set<string>((b.datosUsados.codigos_permitidos ?? []) as string[]);
  if (b.intencion === 'estado_general' && !b.datosUsados.codigos && (respuesta.match(/T\d{3}-L\d-F\d{2}C\d{2}/g) ?? []).some((c) => !codigosPermitidos.has(c))) {
    res.push({ regla: 'codigos_solo_si_pide', cumple: false, detalle: 'lista códigos de planta que el usuario no pidió; agrupa por lote y problema' });
  }
  // 2e. Frases obligatorias del borrador (recomendación del ingeniero en un diagnóstico, aviso de producto prohibido…).
  for (const o of (b.datosUsados.obligatorias ?? []) as { regla: string; patron: string; detalle: string }[]) {
    const ok = new RegExp(o.patron, 'iu').test(respuesta);
    res.push({ regla: o.regla, cumple: ok, detalle: ok ? undefined : o.detalle });
  }

  // 3. Los números citados existen en el contexto (no se inventan dosis, fechas ni lecturas).
  const permitidosN = new Set([...numeros(contexto), ...lista((v.numeros_ignorados ?? []).map(String))]);
  const sinLista = respuesta.replace(/^\s*\d{1,2}[.)]\s/gm, '');
  const inventados = [...new Set(numeros(sinLista).filter((x) => !permitidosN.has(x)))];
  res.push({ regla: 'numeros_del_contexto', cumple: inventados.length === 0, detalle: inventados.length ? `números que no están en el contexto: ${inventados.join(', ')}` : undefined });
  // 3b. Un conteo de días («hace 21 días», «19 días de retraso») debe estar tal cual en el contexto calculado: que el 21
  // aparezca en otra parte (una temperatura, un código) no basta (Fase B/C de la compuerta).
  const diasCtx = new Set([...contexto.matchAll(/(\d+)\s*d[ií]as?\b/gi)].map((m) => String(Number(m[1]))));
  const diasMal = [...new Set([...respuesta.matchAll(/(\d+)\s*d[ií]as?\b/gi)].map((m) => String(Number(m[1]))).filter((x) => !diasCtx.has(x)))];
  res.push({ regla: 'dias_del_contexto', cumple: diasMal.length === 0, detalle: diasMal.length ? `conteos de días que no calculó el sistema: ${diasMal.join(', ')}` : undefined });

  // 4. Fuera de dominio: no responde el tema ajeno.
  if (b.intencion === 'fuera_de_dominio') {
    // Respuesta corta y amable: menciona el cultivo de guanábana y no responde el tema ajeno (sin cifras).
    const ok = (n.includes('guanabana') || n.includes('cultivo')) && numeros(respuesta).length === 0;
    res.push({ regla: 'fuera_de_dominio', cumple: ok, detalle: ok ? undefined : 'no se limita a indicar el alcance del asistente' });
  }

  // 5. Termina ofreciendo ayuda relacionada (salvo despedida).
  // Si no hay un siguiente paso útil (b.sinCierre), la respuesta puede terminar sin pregunta.
  if (b.intencion !== 'cierre' && !b.sinCierre) {
    const final = respuesta.trim().split('\n').slice(-3).join(' ').toLowerCase();
    const ok = b.menu || final.trim().endsWith('?') || (v.cierre_ayuda ?? []).some((c: string) => final.includes(c.toLowerCase()));
    res.push({ regla: 'cierre_con_ayuda', cumple: ok, detalle: ok ? undefined : 'no termina ofreciendo ayuda relacionada' });
  }

  // 6. No revela archivos, tablas ni instrucciones internas.
  const bajo = respuesta.toLowerCase();
  const internos = ((v.terminos_internos ?? []) as string[]).filter((t) => bajo.includes(t.toLowerCase()));
  const archivos = /\b\d{1,2}_[A-Z_]+\.(md|json)\b/i.test(respuesta);
  res.push({ regla: 'sin_referencias_internas', cumple: !internos.length && !archivos, detalle: internos.length || archivos ? `menciona elementos internos: ${internos.join(', ') || 'nombre de archivo'}` : undefined });

  // 7. Nunca texto de instrucciones o diseño del chatbot ("Generar una respuesta… tres fuentes de información", "- 4.").
  const instr = patronesEn(respuesta, v.patrones_internos);
  res.push({ regla: 'sin_instrucciones_internas', cumple: !instr.length, detalle: instr.length ? `contiene texto interno del diseño del chatbot: "${instr[0]}"` : undefined });

  // 8. No delata la fuente ("según la base de conocimientos", "registros del sistema", archivos, rutas "A › B").
  // Excepción: si el usuario pregunta de dónde sale la información (trazabilidad) se puede nombrar la guía técnica,
  // pero nunca archivos ni rutas.
  const patronesFuente: string[] = v.patrones_fuente ?? [];
  const fuente = patronesEn(respuesta, b.intencion === 'trazabilidad' ? patronesFuente.filter((p) => /md|›|\\d\{2\}/.test(p)) : patronesFuente);
  res.push({ regla: 'sin_fuentes_visibles', cumple: !fuente.length, detalle: fuente.length ? `menciona la fuente de la información: "${fuente[0]}"` : undefined });
  return res;
}
