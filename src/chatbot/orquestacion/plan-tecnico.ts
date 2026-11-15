import { buscarEntidades, EntidadKb } from '../conocimiento/lexico';
import { distancia, normalizar, tokens, toleranciaPara } from '../conocimiento/texto';
import { fechaCorta } from '../datos/fechas';
import { AfectacionInfo } from '../datos/tipos';
import { Borrador, nuevoBorrador } from './borrador';
import { algunoCoincide, coincide } from './comprension';
import { asistentePreguntoAntes, ultimoMensajeUsuario } from './conversacion';
import { Aspecto } from './intencion';
import { citar, citarDatos, comoLista, esInterna, limpiarTextoKb, nombreConCientifico, productosPara, SeccionKb, seccionesDe } from './kb-consultas';
import { conArticulo, EntradaPlan, insumoTxt, plantilla, unirLista } from './plan-comun';

const SECCIONES: Record<string, Record<Exclude<Aspecto, 'registros'>, string[]>> = {
  SANITARIA: {
    definicion: ['Clasificación', 'Descripción', 'Síntomas', 'Condiciones favorables', 'Consecuencias', 'Prácticas preventivas'],
    sintomas: ['Síntomas', 'Órganos afectados', 'Condiciones favorables'],
    prevencion: ['Prácticas preventivas', 'Control cultural', 'Control biológico'],
    tratamiento: ['Control cultural', 'Control biológico', 'Control químico', 'Tratamiento recomendado'],
  },
  PRODUCTO: {
    definicion: ['Tipo de producto', 'Ingrediente activo', 'Ingredientes activos', 'Grupo químico', 'Modo de acción', 'Enfermedades que controla', 'Enfermedades que ayuda a prevenir', 'Plagas que controla', 'Plaga que controla', 'Dosis confirmada en la granja', 'Frecuencia de aplicación', 'Forma de aplicación', 'Recomendaciones', 'Compatibilidad'],
    sintomas: [],
    prevencion: ['Recomendaciones', 'Compatibilidad'],
    tratamiento: ['Tipo de producto', 'Ingrediente activo', 'Ingredientes activos', 'Dosis confirmada en la granja', 'Frecuencia de aplicación', 'Forma de aplicación', 'Momento de aplicación', 'Recomendaciones', 'Compatibilidad'],
  },
  PRACTICA: {
    definicion: ['Descripción', 'Recomendaciones', 'Métodos utilizados', 'Momento recomendado', 'Beneficios', 'Observaciones'],
    sintomas: [],
    prevencion: ['Descripción', 'Recomendaciones', 'Métodos utilizados', 'Momento recomendado', 'Beneficios'],
    tratamiento: ['Descripción', 'Recomendaciones', 'Métodos utilizados', 'Momento recomendado'],
  },
};

function grupo(e: EntidadKb) {
  return e.tipo === 'PRODUCTO' ? 'PRODUCTO' : e.tipo === 'PRACTICA' ? 'PRACTICA' : 'SANITARIA';
}

/** Secciones visibles (no internas), sin repetir la misma etiqueta. */
function visibles(ent: EntradaPlan, ss: SeccionKb[]): SeccionKb[] {
  const vistos = new Set<string>();
  return ss.filter((s) => {
    const k = normalizar(s.etiqueta);
    if (esInterna(ent.kb, s.etiqueta) || vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

function renderSecciones(ss: SeccionKb[], primeraComoParrafo = false): string[] {
  return ss.map((s, i) => {
    if (primeraComoParrafo && i === 0 && normalizar(s.etiqueta) === 'descripcion') return limpiarTextoKb(s.texto).split(/\n\s*\n/)[0];
    return `${s.etiqueta}:\n${comoLista(s.texto)}`;
  });
}

/** Registros de la entidad en el lote: confirmación (hay registro) o prevención (no hay). */
function registrosDelLote(ent: EntradaPlan, b: Borrador, e: EntidadKb) {
  if (!ent.lote || !ent.datos?.afectaciones || (e.tipo !== 'ENFERMEDAD' && e.tipo !== 'PLAGA')) return;
  const ne = normalizar(e.nombre);
  const regs = ent.datos.afectaciones.filter((a) => a.estado !== 'ANULADA' && normalizar(a.nombre) === ne);
  citarDatos(b, `Bitácora fitosanitaria de ${ent.lote.nombre}`);
  if (!regs.length) {
    b.partes.push(`En ${ent.lote.nombre} no hay registros de ${e.nombre} por ahora.`);
    return;
  }
  b.registradas.push(e.nombre);
  const lineas = regs.map((a) => lineaAfectacion(a));
  b.partes.push(`En ${ent.lote.nombre} hay ${regs.length} ${regs.length === 1 ? 'registro' : 'registros'} de ${e.nombre}:\n${lineas.join('\n')}`);
  b.hechos.push(...lineas);
  const tratos = regs.flatMap((a) => a.eventos.filter((x) => x.tipo === 'TRATAMIENTO' && x.estado !== 'ANULADO'));
  if (tratos.length) {
    const u = tratos.sort((x, y) => y.fecha.localeCompare(x.fecha))[0];
    const t = `Última aplicación registrada para ${e.nombre}: ${fechaCorta(u.fecha)}${u.insumo ? `, ${insumoTxt(ent.kb, u.insumo)}` : ''}${u.dosis != null ? ` (${u.dosis} ${u.dosisUnidad ?? ''})`.trimEnd() : ''}.`;
    b.partes.push(t);
    b.hechos.push(t);
  }
}

export function lineaAfectacion(a: AfectacionInfo): string {
  const est: Record<string, string> = { ABIERTA: 'abierta', EN_SEGUIMIENTO: 'en seguimiento', RESUELTA: 'resuelta', ANULADA: 'anulada' };
  return `- ${a.nombre} en la planta ${a.planta}: detectada el ${fechaCorta(a.fechaDeteccion)}, severidad ${(a.severidad ?? 'sin dato').toLowerCase()}, estado ${est[a.estado] ?? a.estado.toLowerCase()}${a.ultimoResultado ? `, último resultado ${a.ultimoResultado.toLowerCase().replace('_', ' ')}` : ''}.`;
}

function restringidosEn(ent: EntradaPlan, texto: string): string[] {
  const lista: { nombre: string }[] = ent.kb.ajustes.validacion?.productos_restringidos ?? [];
  const n = normalizar(texto);
  return lista.filter((r) => n.includes(normalizar(r.nombre))).map((r) => r.nombre);
}

/** Productos registrados en la base de conocimientos para una enfermedad o plaga. */
function productos(ent: EntradaPlan, b: Borrador, e: EntidadKb) {
  const prods = productosPara(ent.kb, e);
  if (!prods.length) {
    b.partes.push(`Para ${e.nombre} no hay un producto fitosanitario específico registrado; el manejo se basa en prácticas preventivas y culturales.`);
    return;
  }
  const lineas: string[] = [];
  for (const p of prods) {
    const val = (et: string[]) => p.secciones.find((s) => et.includes(normalizar(s.etiqueta)))?.texto;
    if (p.restringido) {
      const nombres = restringidosEn(ent, p.secciones.map((s) => s.texto).join(' ') + ' ' + p.entidad.nombreCompleto);
      const rec = p.secciones.find((s) => normalizar(s.etiqueta) === 'recomendaciones');
      b.advertencias.push(
        `${nombres.length ? nombres.join(', ') : p.entidad.nombre}: no deben aplicarse porque están prohibidos o sin registro vigente en Ecuador.` +
          (rec ? ` ${limpiarTextoKb(rec.texto).split('\n')[0]}` : ''),
      );
      citar(b, p.secciones.filter((s) => ['recomendaciones', 'ingredientes activos y dosis (segun fuente academica)'].includes(normalizar(s.etiqueta))));
      continue;
    }
    const tipo = val(['tipo de producto']);
    const ia = val(['ingrediente activo', 'composicion']);
    const dosis = val(['dosis confirmada en la granja']);
    // Si la composición ya trae la dosis (p. ej. "20 cc … en 16 litros"), no se dice que falta.
    const dosisEnComposicion = !!ia && /\d+\s*(cc|ml|l|g|kg|litros?|gramos?)\b/i.test(ia);
    // Una frase por producto: qué es, ingrediente activo y dosis; si no está confirmado en la granja, en la misma frase.
    const tipoTxt = tipo ? limpiarTextoKb(tipo).replace(/\.$/, '') : '';
    const partes = [
      tipoTxt && tipoTxt.charAt(0).toLowerCase() + tipoTxt.slice(1),
      ia && `${dosisEnComposicion ? 'composición y dosis' : 'ingrediente activo'}: ${limpiarTextoKb(ia).replace(/\.$/, '')}`,
      dosis ? `dosis confirmada: ${limpiarTextoKb(dosis).replace(/\.$/, '')}` : dosisEnComposicion ? null : 'sin dosis registrada',
    ].filter(Boolean);
    const evid = val(['evidencia utilizada']);
    const noConfirmado = !!evid && /no se registra evidencia de uso confirmado/i.test(evid);
    lineas.push(`- ${p.entidad.nombre}: ${partes.join(', ')}.${noConfirmado ? ' Su uso no está confirmado en la granja; hay que validarlo con el técnico.' : ''}`);
    citar(b, p.secciones.filter((s) => ['tipo de producto', 'ingrediente activo', 'dosis confirmada en la granja', 'enfermedades que controla', 'plagas que controla', 'plaga que controla', 'enfermedades que ayuda a prevenir'].includes(normalizar(s.etiqueta))));
  }
  if (lineas.length) {
    // La advertencia de uso va en el mismo bloque que la lista: si el recorte quita la lista, no queda suelta.
    const uso = lineas.length === 1 ? 'Úselo solo con las recomendaciones técnicas y el criterio del responsable del cultivo.' : 'Úselos solo con las recomendaciones técnicas y el criterio del responsable del cultivo.';
    b.partes.push(`Estos son los productos registrados para ${conArticulo(e.nombre)}, como apoyo a las prácticas preventivas y culturales:\n${lineas.join('\n')}\n${uso}`);
  }
}

export function planEntidad(ent: EntradaPlan, e: EntidadKb, aspecto: Aspecto | null): Borrador {
  const t = ent.textos;
  const b = nuevoBorrador('consulta_tecnica', { entidad: e, lote: ent.lote, aspecto });
  const nombre = nombreConCientifico(e);
  if (!aspecto) {
    // Consulta ambigua sobre una entidad: opciones numeradas (14_FLUJOS_CONVERSACIONALES.md).
    const m = t.menu_entidad;
    b.menu = true;
    b.partes.push(plantilla(m.pregunta, { entidad: conArticulo(e.nombre) }));
    b.sugerencias = m.opciones.map((o: any) => plantilla(o.texto, { entidad: conArticulo(e.nombre) }));
    if (ent.lote && m.opcion_registros) b.sugerencias.push(plantilla(m.opcion_registros.texto, { entidad: conArticulo(e.nombre), lote: ent.lote.nombre }));
    return b;
  }
  if (aspecto === 'registros') {
    // "¿Fue correcto lo que apliqué?" con un producto prohibido registrado: se responde primero que no (C10).
    const disc = ent.datos?.discrepancias ?? [];
    if (disc.length && algunoCoincide(ent.pregunta.normal, ['fue correct*', 'estuvo bien', 'hice bien', 'es correct*', 'esta bien', 'estuvo correct*'])) {
      b.partes.push('No, esa aplicación no puede considerarse correcta: el producto que se aplicó está prohibido o sin registro vigente en Ecuador. El registro queda como constancia de lo que se hizo; lo recomendable es avisar al docente responsable y revisar el lote.');
    }
    for (const d of disc) b.advertencias.push(d);
    b.partes.push(`Registros de ${conArticulo(e.nombre)}:`);
    registrosDelLote(ent, b, e);
    if (!ent.lote) b.limitaciones.push('Indique el lote para revisar sus registros.');
    b.cierre = t.cierres.estado_lote;
    return b;
  }
  const g = grupo(e);
  const ss = visibles(ent, seccionesDe(ent.kb, e, SECCIONES[g][aspecto]));
  const ajenos = productosNoRegistrados(ent);
  if (ajenos.length) {
    // «¿Puedo usar X?» con un producto no registrado: lo primero que se responde es que no.
    const aviso = `No puedo recomendar ${ajenos.join(', ')}: no está entre los productos registrados para la granja; solo trabajo con los registrados.`;
    b.advertencias.push(aviso);
    b.partes.unshift(aviso);
  }
  // Si pregunta por el producto, los productos van primero (el recorte por largo nunca debe quitar lo que se preguntó).
  const pidePorProducto = algunoCoincide(ent.pregunta.normal, ['producto*', 'que aplico', 'que aplicar', 'que se aplica', 'fungicida*', 'insecticida*', 'que le pongo', 'que le echo', 'quimico*', 'con que fumigo', 'que fumigo']);
  if (aspecto === 'tratamiento' && g === 'SANITARIA') {
    if (pidePorProducto) {
      productos(ent, b, e);
      b.partes.push(`Recuerde que para ${conArticulo(e.nombre)} lo primero son las prácticas preventivas y culturales; los productos químicos son un complemento.`);
      citar(b, ss);
    } else {
      b.partes.push(`Para ${conArticulo(e.nombre)}, lo primero son las prácticas preventivas y culturales; los productos químicos son un complemento.`);
      b.partes.push(...renderSecciones(ss));
      citar(b, ss);
      productos(ent, b, e);
    }
  } else if (aspecto === 'definicion' && g === 'SANITARIA' && ss.length) {
    // Definición: una frase directa (qué es) y lo esencial de la descripción; el resto se ofrece al cerrar.
    const clasif = ss.find((s) => normalizar(s.etiqueta) === 'clasificacion');
    const desc = ss.find((s) => normalizar(s.etiqueta) === 'descripcion');
    const que = clasif ? limpiarTextoKb(clasif.texto).replace(/^[-•]\s*/, '').replace(/\.$/, '').trim() : '';
    // Artículo por la terminación del sustantivo (enfermedad, plaga, infección → una; hongo, insecto → un).
    const articulo = /^(un|una|el|la)\b/i.test(que) ? '' : /(a|dad|ci[oó]n|si[oó]n|tud|umbre)$/i.test(que.split(' ')[0]) ? 'una ' : 'un ';
    b.partes.push(que ? `${nombreEnFrase(e)} es ${articulo}${que.charAt(0).toLowerCase()}${que.slice(1)}.` : `Le cuento sobre ${nombre}.`);
    if (desc) b.partes.push(prosa(desc.texto, 2));
    citar(b, ss);
  } else if (!ss.length) {
    b.partes.push(`No tengo información de ${aspecto === 'sintomas' ? 'síntomas' : 'ese tipo'} para ${e.nombre}.`);
  } else {
    const intro: Record<string, string> = {
      definicion: `Le cuento sobre ${nombre}.`,
      sintomas: `Así se reconoce ${conArticulo(e.nombre)}:`,
      prevencion: `Para prevenir ${conArticulo(e.nombre)}:`,
      tratamiento: '',
    };
    if (intro[aspecto]) b.partes.push(intro[aspecto]);
    b.partes.push(...renderSecciones(ss, aspecto === 'definicion'));
    citar(b, ss);
    if (g === 'PRODUCTO') {
      const todo = ss.map((s) => s.texto).join(' ') + ' ' + e.nombreCompleto;
      const rest = restringidosEn(ent, todo);
      if (rest.length || /no recomendad/i.test(e.nombreCompleto)) b.advertencias.push(`${rest.length ? rest.join(', ') : e.nombre} no debe aplicarse: está prohibido o sin registro vigente en Ecuador.`);
    }
  }
  registrosDelLote(ent, b, e);
  b.cierre = t.cierres[aspecto] ?? t.cierres.consulta_tecnica;
  b.sugerencias = (t.sugerencias[aspecto] ?? []).map((s: string) => plantilla(s, { entidad: conArticulo(e.nombre), lote: ent.lote?.nombre ?? 'el lote' }));
  return b;
}

/** Palabras de la pregunta con forma de ingrediente activo que no existen en la base de conocimientos ni en el sistema. */
export function productosNoRegistrados(ent: EntradaPlan): string[] {
  const sufijos: string[] = (ent.kb.ajustes.validacion?.sufijos_ingrediente_activo ?? []).map(normalizar);
  const registrados = normalizar((ent.datos?.productosRegistrados ?? []).join(' '));
  return [...new Set(ent.pregunta.normal.split(' '))].filter(
    (w) => w.length >= 6 && sufijos.some((x) => w.endsWith(x)) && !registrados.includes(w) && ent.kb.recuperador.terminosDesconocidos(w).length > 0,
  );
}

/** Síntomas descritos sin nombre: enfermedades/plagas compatibles, sin confirmar, y preguntas para precisar. */
export function planSintomas(ent: EntradaPlan): Borrador {
  const t = ent.textos;
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote, aspecto: 'sintomas' });
  const previo = asistentePreguntoAntes(ent.historial) ? ultimoMensajeUsuario(ent.historial) : null;
  const consulta = [previo, ent.pregunta.expandido].filter(Boolean).join(' ');
  const res = ent.kb.recuperador.buscar(consulta, { categorias: ['ENFERMEDAD', 'PLAGA'], limite: 25 });
  const sintomaticos = res.filter((r) => r.fragmento.secciones.some((s) => /sintoma|organos afectados|consecuencia/.test(normalizar(s.etiqueta))));
  const porEntidad = new Map<string, number>();
  for (const r of sintomaticos) if (r.fragmento.entidad) porEntidad.set(r.fragmento.entidad, Math.max(porEntidad.get(r.fragmento.entidad) ?? 0, r.puntaje));
  // Puntaje final = cobertura: cuántas palabras de la descripción aparecen en la sección "Síntomas" de cada ficha.
  // Solo cuentan las palabras de síntoma (manchas, negras, secamiento…), no las genéricas (hoja, planta).
  const patronesSintoma: string[] = ent.kb.ajustes.intenciones?.palabras_sintoma ?? [];
  const todas = [...new Set(normalizar(consulta).split(' '))];
  const deSintoma = [...new Set(todas.filter((w) => algunoCoincide(w, patronesSintoma)).flatMap((w) => tokens(w)))];
  const palabras = deSintoma.length ? deSintoma : [...new Set(tokens(consulta))];
  const cobertura = (nombre: string) => {
    const e = ent.kb.entidades.find((x) => x.nombreCompleto === nombre);
    const sint = e ? tokens(seccionesDe(ent.kb, e, ['Síntomas', 'Órganos afectados']).map((x) => x.texto).join(' ')) : [];
    return palabras.filter((w) => sint.some((t) => t === w || (toleranciaPara(w) > 0 && distancia(t, w, 1) <= 1))).length;
  };
  for (const k of porEntidad.keys()) porEntidad.set(k, cobertura(k) + porEntidad.get(k)! / 100);
  const orden = [...porEntidad.entries()].sort((a, c) => c[1] - a[1]);
  const tope = orden[0]?.[1] ?? 0;
  const candidatos = orden.filter(([, p]) => p >= tope * 0.6).slice(0, 3);
  const entidades = candidatos
    .map(([n]) => ent.kb.entidades.find((e) => e.nombreCompleto === n))
    .filter((e): e is EntidadKb => !!e);
  if (!entidades.length) {
    b.partes.push('Lo que describe no coincide con ninguna enfermedad o plaga que yo tenga registrada.');
    b.partes.push(t.incompleta.texto + '\n' + t.incompleta.preguntas.map((p: string) => `- ${p}`).join('\n'));
    b.cierre = t.incompleta.cierre;
    return b;
  }
  const dominante = candidatos.length === 1 || candidatos[0][1] >= candidatos[1][1] * 1.5;
  const nivel = dominante ? (previo ? 'alta' : 'moderada') : 'baja';
  const tipos = new Set(entidades.map((e) => e.tipo));
  const clase = tipos.size > 1 ? 'enfermedades o plagas' : tipos.has('PLAGA') ? 'plagas' : 'enfermedades';
  b.partes.push(
    entidades.length > 1
      ? `Lo que describe puede deberse a varias ${clase}; solo con la descripción no puedo confirmar cuál es.`
      : `Lo que describe coincide con ${nombreConCientifico(entidades[0])}, aunque solo con la descripción no puedo confirmarlo; conviene inspeccionar la planta.`,
  );
  for (const e of entidades) {
    const ss = visibles(ent, seccionesDe(ent.kb, e, ['Síntomas'])).slice(0, 1);
    citar(b, ss);
    const probable = e === entidades[0] && nivel !== 'baja' ? 'Lo más probable es' : 'Podría ser';
    const conCientifico = nombreConCientifico(e);
    b.partes.push(`${probable} ${conArticulo(e.nombre)}${conCientifico.slice(e.nombre.length)}:\n${ss.length ? comoLista(ss[0].texto, 4) : '- Sin síntomas registrados.'}`);
  }
  const n = ent.pregunta.expandido;
  const clave = coincide(n, 'perforacion*') || coincide(n, 'orificio*') ? 'perforacion' : coincide(n, 'mancha*') ? 'mancha' : coincide(n, 'secamiento') || coincide(n, 'seca*') ? 'secamiento' : algunoCoincide(n, ['insecto*', 'larva*', 'bicho*', 'hormiga*']) ? 'insecto' : 'general';
  if (!previo) {
    b.partes.push(`Para orientarle mejor: ${(t.preguntas_sintomas[clave] ?? t.preguntas_sintomas.general).slice(0, 3).join(' ')}`);
    b.datosUsados.aclaracion = true;
    b.cierre = null;
  } else {
    b.partes.push('Lo recomendable es hacer una inspección para confirmarlo y registrarla en Sanidad.');
    b.cierre = t.cierres.sintomas;
  }
  b.sugerencias = entidades.slice(0, 2).map((e) => `Síntomas de ${conArticulo(e.nombre)}`);
  return b;
}

export function planIncompleta(ent: EntradaPlan): Borrador {
  const t = ent.textos.incompleta;
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote });
  // Máximo 3 preguntas, en una sola frase y sin repetir la misma idea (caso «Mi planta está mal»).
  b.partes.push(`${t.texto} ${t.preguntas.slice(0, 3).join(' ')}`);
  b.cierre = t.cierre ?? null;
  b.datosUsados.aclaracion = true;
  return b;
}

/** ¿El usuario nombra algo concreto (enfermedad o plaga) que no está en la base de conocimientos? */
export function nombreDesconocido(ent: EntradaPlan): boolean {
  const cfg = ent.kb.ajustes.intenciones ?? {};
  const texto = ent.pregunta.sinModismos;
  const entreComillas = /["'“”‘’«»]([^"'“”‘’«»]{3,})["'“”‘’«»]/.exec(ent.pregunta.original);
  const desconocidos = ent.kb.recuperador.terminosDesconocidos(entreComillas ? entreComillas[1] : texto);
  if (!desconocidos.length) return false;
  return !!entreComillas || algunoCoincide(texto, cfg.pistas_nombre ?? []);
}

export function planDesconocido(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote });
  b.partes.push(ent.textos.sin_info_entidad);
  b.partes.push('Si observa síntomas en la planta, puede describirlos (por ejemplo, manchas, perforaciones o secamiento y en qué parte aparecen) para compararlos con las enfermedades y plagas registradas.');
  b.cierre = '¿Desea describir los síntomas que observa?';
  b.datosUsados.aclaracion = true;
  return b;
}

/** Prosa corta a partir de una sección: hasta `max` oraciones; las viñetas se unen en una frase. Sin títulos. */
export function prosa(texto: string, max = 3): string {
  const lineas = limpiarTextoKb(texto).split('\n').map((l) => l.replace(/^\s*[•\-–]\s*/, '').trim()).filter(Boolean);
  const viñetas = limpiarTextoKb(texto).split('\n').filter((l) => /^\s*[•\-–]\s/.test(l)).length;
  if (viñetas >= 2 && viñetas >= lineas.length - 1) {
    const items = lineas.slice(0, 5).map((l) => l.replace(/\.$/, '')).map((l, i) => (i === 0 ? l : l.charAt(0).toLowerCase() + l.slice(1)));
    return `${unirLista(items)}.`;
  }
  const oraciones = lineas.join(' ').split(/(?<=[.!?])\s+/);
  return oraciones.slice(0, max).join(' ');
}

/**
 * Consulta sin una enfermedad, plaga, producto o práctica concreta. Nunca vuelca fragmentos: si la coincidencia es clara,
 * responde en prosa corta con una sola sección; si no, hace una pregunta concreta para entender qué se busca.
 */
export function planGeneral(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote });
  const t = ent.textos;
  const n = ent.pregunta.normal;
  // Habla de sus propias plantas o lotes, o pide un tratamiento sin decir para qué: se pregunta en vez de adivinar.
  const propio = algunoCoincide(n, ['tengo', 'mis', 'mi planta', 'mi lote', 'mi cultivo', 'mis plantas']);
  const pideManejo = algunoCoincide(n, ['tratamiento*', 'trato', 'tratar', 'control*', 'recomiend*', 'que aplico', 'que hago', 'que le pongo', 'curar']);
  const res = ent.kb.recuperador.buscar(ent.pregunta.expandido, { limite: 5 });
  const tope = res[0]?.puntaje ?? 0;
  const umbral = Number(t.aclaraciones?.puntaje_minimo_respuesta ?? 9);
  if (propio || pideManejo || tope < umbral) {
    const a = pideManejo && !propio ? t.aclaraciones?.tratamiento : t.aclaraciones?.general;
    if (tope < 4 && !propio && !pideManejo) {
      b.partes.push(t.sin_info_general);
    } else if (a) {
      b.partes.push(a.texto);
      b.sugerencias = a.sugerencias ?? [];
      b.datosUsados.aclaracion = true;
    } else b.partes.push(t.sin_info_general);
    b.cierre = null;
    return b;
  }
  const f = res[0].fragmento;
  const s = f.secciones.find((x) => x.texto && !esInterna(ent.kb, x.etiqueta) && /descripcion|recomendacion|informacion relevante|definicion/.test(normalizar(x.etiqueta))) ?? f.secciones.find((x) => x.texto && !esInterna(ent.kb, x.etiqueta));
  if (!s) {
    b.partes.push(t.sin_info_general);
    return b;
  }
  b.partes.push(prosa(s.texto));
  citar(b, [{ etiqueta: s.etiqueta, texto: s.texto, fragmento: f }]);
  b.cierre = t.cierres.consulta_tecnica;
  return b;
}

export function planGlosario(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('glosario', { lote: ent.lote });
  const g = ent.termino;
  if (!g) {
    if (nombreDesconocido(ent) || ent.kb.recuperador.terminosDesconocidos(ent.pregunta.sinModismos).length) {
      b.partes.push('Ese término no lo tengo registrado.');
      b.cierre = ent.textos.cierres.glosario;
      return b;
    }
    return { ...planGeneral(ent), intencion: 'glosario' };
  }
  const f = ent.kb.fragmentos.find((x) => x.id === g.fragmentoId)!;
  b.partes.push(`${g.termino}: ${limpiarTextoKb(g.definicion).replace(/\n*Fuente:.*$/s, '').trim()}`);
  citar(b, [{ etiqueta: g.termino, texto: g.definicion, fragmento: f }]);
  b.cierre = ent.textos.cierres.glosario;
  return b;
}

/** "¿De dónde sacaste esa dosis?": origen de la información sin nombrar archivos (12_ESTILO_RESPUESTA.md, Regla 13). */
export function planTrazabilidad(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('trazabilidad', { lote: ent.lote });
  const previo = [...ent.historial].reverse().find((t) => t.rol === 'asistente')?.texto ?? '';
  const productos = buscarEntidades(previo, ent.kb.entidades, ['PRODUCTO']);
  const e = productos[0] ?? ent.entidad;
  if (!e) {
    b.partes.push('Lo que le respondo viene de la guía técnica de la granja (literatura técnica del cultivo y la entrevista con el Ing. Paúl González) y de los registros de Sanidad de sus lotes, tareas y sensores. No uso información de Internet.');
    b.cierre = ent.textos.cierres.trazabilidad;
    return b;
  }
  const evid = seccionesDe(ent.kb, e, ['Evidencia utilizada', 'Fuentes']);
  b.entidad = e;
  b.partes.push(`La información sobre ${e.nombre} viene de la guía técnica de la granja, no de Internet.`);
  const ev = evid.find((s) => normalizar(s.etiqueta) === 'evidencia utilizada');
  if (ev) b.partes.push(`En concreto: ${limpiarTextoKb(ev.texto).split('\n').filter(Boolean).slice(0, 2).join(' ')}`);
  citar(b, evid);
  b.cierre = ent.textos.cierres.trazabilidad;
  return b;
}

export function planConversacion(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('conversacion', { lote: ent.lote });
  const nombres: string[] = [];
  for (const t of ent.historial) for (const e of buscarEntidades(t.texto, ent.kb.entidades)) if (!nombres.includes(e.nombre)) nombres.push(e.nombre);
  if (ent.entidad && !nombres.includes(ent.entidad.nombre)) nombres.unshift(ent.entidad.nombre);
  if (!nombres.length) {
    b.partes.push('En esta conversación todavía no se ha tratado una enfermedad, plaga o producto específico.');
  } else {
    b.partes.push(`Sí. Durante esta conversación se habló de: ${nombres.join(', ')}.`);
    b.partes.push(`Si lo desea podemos continuar revisando:\n- Productos registrados.\n- Actividades realizadas.\n- Condiciones ambientales.\n- Medidas preventivas.`);
    b.sugerencias = nombres.slice(0, 2).map((n) => `Prevención de ${n}`);
  }
  b.cierre = ent.textos.cierres.conversacion;
  return b;
}

interface OpcionDescripcion {
  entidad: string;
  rasgo: string;
  respaldo: string;
}
interface Descripcion {
  palabras: string[];
  opciones: OpcionDescripcion[];
}

/** Descripción coloquial ("el bichito blanco del tronco") de reglas/ajustes/nombres_comunes.json, si la pregunta la usa. */
export function descripcionColoquial(ent: EntradaPlan): Descripcion | null {
  const lista: Descripcion[] = ent.kb.ajustes.nombres_comunes?.descripciones ?? [];
  const t = ent.pregunta.normal;
  return lista.find((d) => d.palabras.every((grupo) => grupo.split('|').some((p) => (p.includes(' ') ? p.split(' ').every((w) => coincide(t, w)) : coincide(t, p))))) ?? null;
}

/** Nombre popular que usó el usuario para la entidad ("avispa de la semilla" → Avispa de la guanábana). */
export function nombrePopularUsado(ent: EntradaPlan, e: EntidadKb): string | null {
  const t = ent.pregunta.normal;
  if (coincide(t, normalizar(e.nombre))) return null;
  const n = ((ent.kb.ajustes.nombres_comunes?.nombres ?? []) as { popular: string; entidad: string }[]).find(
    (x) => normalizar(e.nombreCompleto).startsWith(normalizar(x.entidad)) && coincide(t, normalizar(x.popular)),
  );
  return n && normalizar(n.popular) !== normalizar(e.nombre) && !normalizar(e.nombre).startsWith(normalizar(n.popular)) ? n.popular : null;
}

/**
 * Guía cuando el usuario describe algo sin nombrarlo: 2 o 3 opciones con su rasgo (de la base), una pregunta para
 * confirmar y, si alguna ya está registrada en sus lotes, se le recuerda (Fases 3 y 4 del pulido 2).
 */
export function planOpciones(ent: EntradaPlan, d: Descripcion): Borrador {
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote, aspecto: 'sintomas' });
  const opciones = d.opciones
    .map((o) => ({ o, e: ent.kb.entidades.find((x) => normalizar(x.nombreCompleto).startsWith(normalizar(o.entidad))) }))
    .filter((x): x is { o: OpcionDescripcion; e: EntidadKb } => !!x.e);
  const items = opciones.map(({ o, e }, i) => `${i + 1}) ${conArticulo(e.nombre)}, ${o.rasgo}`);
  b.partes.push(`Por lo que cuentas, puede ser una de estas ${opciones.length === 2 ? 'dos' : 'tres'}: ${items.join('; ')}.`);
  for (const { o, e } of opciones) {
    const f = ent.kb.fragmentos.find((x) => x.archivo === e.archivo && x.texto.includes(o.respaldo)) ?? ent.kb.fragmentos.find((x) => x.texto.includes(o.respaldo));
    if (f) citar(b, [{ etiqueta: f.secciones[0]?.etiqueta ?? f.bloque, texto: '', fragmento: f }]);
  }
  // Conectar con lo ya registrado en sus lotes.
  const regs = (ent.datos?.afectaciones ?? []).filter((a) => (a.estado === 'ABIERTA' || a.estado === 'EN_SEGUIMIENTO') && opciones.some(({ e }) => normalizar(a.nombre) === normalizar(e.nombre)));
  if (regs.length) {
    const r = regs[0];
    b.partes.push(`En tus lotes ya hay ${r.nombre.toLowerCase()} ${/^(el|los) /.test(conArticulo(r.nombre)) ? 'registrado' : 'registrada'} en la planta ${r.planta}${regs.length > 1 ? ` y en ${regs.length - 1} ${regs.length - 1 === 1 ? 'planta más' : 'plantas más'}` : ''}. ¿Es una de esas plantas?`);
    b.hechos.push(...regs.map((a) => lineaAfectacion(a)));
    b.registradas.push(...regs.map((a) => a.nombre));
  }
  b.partes.push('¿Cuál se parece más a lo que ves? Puedes responder con el número.');
  b.datosUsados.aclaracion = true;
  b.cierre = null;
  b.sinCierre = true;
  b.sugerencias = opciones.map(({ e }) => `Cómo reconocer ${conArticulo(e.nombre)}`);
  return b;
}

/** "El cuatzo", "La antracnosis (Colletotrichum gloeosporioides)": artículo y científico solo si es corto. */
export function nombreEnFrase(e: EntidadKb): string {
  const c = e.nombreCientifico && e.nombreCientifico.length <= 40 ? ` (${e.nombreCientifico.replace(/\.$/, '')})` : '';
  const n = conArticulo(e.nombre);
  return `${n.charAt(0).toUpperCase()}${n.slice(1)}${c}`;
}
