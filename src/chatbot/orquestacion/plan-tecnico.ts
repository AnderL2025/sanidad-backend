import { buscarEntidades, EntidadKb } from '../conocimiento/lexico';
import { distancia, normalizar, tokens, toleranciaPara } from '../conocimiento/texto';
import { fechaCorta } from '../datos/fechas';
import { AfectacionInfo } from '../datos/tipos';
import { Borrador, nuevoBorrador } from './borrador';
import { algunoCoincide, coincide } from './comprension';
import { asistentePreguntoAntes, ultimoMensajeUsuario } from './conversacion';
import { Aspecto } from './intencion';
import { citar, citarDatos, comoLista, esInterna, limpiarTextoKb, nombreConCientifico, productosPara, SeccionKb, seccionesDe } from './kb-consultas';
import { EntradaPlan, plantilla, unirLista } from './plan-comun';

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
    b.partes.push(`Según los registros del sistema, actualmente no existen registros de ${e.nombre} en ${ent.lote.nombre}.`);
    return;
  }
  b.registradas.push(e.nombre);
  const lineas = regs.map((a) => lineaAfectacion(a));
  b.partes.push(`Según los registros del sistema, en ${ent.lote.nombre} existen ${regs.length} registro(s) de ${e.nombre}:\n${lineas.join('\n')}`);
  b.hechos.push(...lineas);
  const tratos = regs.flatMap((a) => a.eventos.filter((x) => x.tipo === 'TRATAMIENTO' && x.estado !== 'ANULADO'));
  if (tratos.length) {
    const u = tratos.sort((x, y) => y.fecha.localeCompare(x.fecha))[0];
    const t = `Última aplicación registrada para ${e.nombre}: ${fechaCorta(u.fecha)}${u.insumo ? `, ${u.insumo}` : ''}${u.dosis != null ? ` (${u.dosis} ${u.dosisUnidad ?? ''})`.trimEnd() : ''}.`;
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
    b.partes.push(`La base de conocimientos no registra un producto fitosanitario específico para ${e.nombre}; se priorizan las prácticas preventivas y culturales.`);
    return;
  }
  const lineas: string[] = [];
  for (const p of prods) {
    const val = (et: string[]) => p.secciones.find((s) => et.includes(normalizar(s.etiqueta)))?.texto;
    if (p.restringido) {
      const nombres = restringidosEn(ent, p.secciones.map((s) => s.texto).join(' ') + ' ' + p.entidad.nombreCompleto);
      const rec = p.secciones.find((s) => normalizar(s.etiqueta) === 'recomendaciones');
      b.advertencias.push(
        `${nombres.length ? nombres.join(', ') : p.entidad.nombre}: según la base de conocimientos no deben aplicarse por estar prohibidos o sin registro vigente en Ecuador.` +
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
    const partes = [
      tipo && limpiarTextoKb(tipo).replace(/\.$/, ''),
      ia && `${dosisEnComposicion ? 'composición y dosis según la ficha' : 'ingrediente activo'}: ${limpiarTextoKb(ia).replace(/\.$/, '')}`,
      dosis ? `dosis registrada: ${limpiarTextoKb(dosis).replace(/\.$/, '')}` : dosisEnComposicion ? null : 'la dosis no está registrada en la base de conocimientos',
    ].filter(Boolean);
    lineas.push(`- ${p.entidad.nombre}: ${partes.join('; ')}.`);
    const evid = val(['evidencia utilizada']);
    if (evid && /no se registra evidencia de uso confirmado/i.test(evid)) lineas.push(`  (La base de conocimientos indica que su uso no está confirmado en la granja y debe validarse con el técnico.)`);
    citar(b, p.secciones.filter((s) => ['tipo de producto', 'ingrediente activo', 'dosis confirmada en la granja', 'enfermedades que controla', 'plagas que controla', 'plaga que controla', 'enfermedades que ayuda a prevenir'].includes(normalizar(s.etiqueta))));
  }
  if (lineas.length) {
    b.partes.push(`Productos registrados en la base de conocimientos para ${e.nombre} (como medida complementaria, después de las prácticas preventivas y culturales):\n${lineas.join('\n')}`);
    b.partes.push('Deben utilizarse únicamente siguiendo las recomendaciones técnicas registradas y el criterio del responsable del cultivo.');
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
    b.partes.push(plantilla(m.pregunta, { entidad: e.nombre }));
    b.sugerencias = m.opciones.map((o: any) => plantilla(o.texto, { entidad: e.nombre }));
    if (ent.lote && m.opcion_registros) b.sugerencias.push(plantilla(m.opcion_registros.texto, { entidad: e.nombre, lote: ent.lote.nombre }));
    return b;
  }
  if (aspecto === 'registros') {
    b.partes.push(`Registros de ${e.nombre}:`);
    registrosDelLote(ent, b, e);
    if (!ent.lote) b.limitaciones.push('Indique el lote para revisar sus registros.');
    b.cierre = t.cierres.estado_lote;
    return b;
  }
  const g = grupo(e);
  const ss = visibles(ent, seccionesDe(ent.kb, e, SECCIONES[g][aspecto]));
  const ajenos = productosNoRegistrados(ent);
  if (ajenos.length) b.advertencias.push(`${ajenos.join(', ')} no está registrado en la base de conocimientos ni en el sistema; solo pueden recomendarse los productos registrados.`);
  if (aspecto === 'tratamiento' && g === 'SANITARIA') {
    b.partes.push(`Según la base de conocimientos, el manejo de ${nombre} prioriza las prácticas preventivas y culturales; los productos químicos son una medida complementaria.`);
    b.partes.push(...renderSecciones(ss));
    citar(b, ss);
    productos(ent, b, e);
  } else if (!ss.length) {
    b.partes.push(`La base de conocimientos no tiene información de ${aspecto === 'sintomas' ? 'síntomas' : 'ese tipo'} para ${e.nombre}.`);
  } else {
    const intro: Record<string, string> = {
      definicion: `Según la base de conocimientos, ${nombre}:`,
      sintomas: `Según la base de conocimientos, estos son los síntomas de ${nombre}:`,
      prevencion: `Según la base de conocimientos, las prácticas preventivas para ${nombre} son:`,
      tratamiento: `Según la base de conocimientos, sobre ${nombre}:`,
    };
    b.partes.push(intro[aspecto]);
    b.partes.push(...renderSecciones(ss, aspecto === 'definicion'));
    citar(b, ss);
    if (g === 'PRODUCTO') {
      const todo = ss.map((s) => s.texto).join(' ') + ' ' + e.nombreCompleto;
      const rest = restringidosEn(ent, todo);
      if (rest.length || /no recomendad/i.test(e.nombreCompleto)) b.advertencias.push(`Según la base de conocimientos, ${rest.length ? rest.join(', ') : e.nombre} no debe aplicarse por estar prohibido o sin registro vigente en Ecuador.`);
    }
  }
  registrosDelLote(ent, b, e);
  b.cierre = t.cierres[aspecto] ?? t.cierres.consulta_tecnica;
  b.sugerencias = (t.sugerencias[aspecto] ?? []).map((s: string) => plantilla(s, { entidad: e.nombre, lote: ent.lote?.nombre ?? 'el lote' }));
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
    b.partes.push('Los síntomas descritos no coinciden con ninguna enfermedad o plaga registrada en la base de conocimientos.');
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
      ? `Los síntomas descritos pueden estar asociados a varias ${clase} registradas en la base de conocimientos. No es posible confirmar cuál es únicamente con la descripción.`
      : `Los síntomas descritos son compatibles con ${nombreConCientifico(entidades[0])}, según la base de conocimientos. No es posible confirmarlo únicamente con la descripción; se recomienda una inspección.`,
  );
  for (const e of entidades) {
    const ss = visibles(ent, seccionesDe(ent.kb, e, ['Síntomas'])).slice(0, 1);
    citar(b, ss);
    b.partes.push(`${nombreConCientifico(e)} (compatibilidad ${e === entidades[0] ? nivel : 'baja'}):\n${ss.length ? comoLista(ss[0].texto, 4) : '- Sin síntomas registrados.'}`);
  }
  const n = ent.pregunta.expandido;
  const clave = coincide(n, 'perforacion*') || coincide(n, 'orificio*') ? 'perforacion' : coincide(n, 'mancha*') ? 'mancha' : coincide(n, 'secamiento') || coincide(n, 'seca*') ? 'secamiento' : algunoCoincide(n, ['insecto*', 'larva*', 'bicho*', 'hormiga*']) ? 'insecto' : 'general';
  if (!previo) {
    b.partes.push(`Para realizar un análisis más preciso necesito conocer:\n${(t.preguntas_sintomas[clave] ?? t.preguntas_sintomas.general).map((p: string) => `- ${p}`).join('\n')}`);
  } else {
    b.partes.push('Se recomienda realizar una inspección para confirmar el diagnóstico y registrarla en el sistema.');
  }
  b.cierre = t.cierres.sintomas;
  b.sugerencias = entidades.slice(0, 2).map((e) => `Síntomas de ${e.nombre}`);
  return b;
}

export function planIncompleta(ent: EntradaPlan): Borrador {
  const t = ent.textos.incompleta;
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote });
  b.partes.push(`${t.texto}\n\nPor favor indique:\n${t.preguntas.map((p: string) => `- ${p}`).join('\n')}`);
  b.cierre = t.cierre;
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
      b.partes.push('Ese término no está registrado en el glosario ni en la base de conocimientos del sistema.');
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
    b.partes.push('Las respuestas se construyen solo con la base de conocimientos técnica del sistema y con los registros del sistema (bitácora fitosanitaria, tareas y sensores). No se usa información de Internet.');
    b.cierre = ent.textos.cierres.trazabilidad;
    return b;
  }
  const evid = seccionesDe(ent.kb, e, ['Evidencia utilizada', 'Fuentes']);
  b.entidad = e;
  b.partes.push(`La información sobre ${e.nombre} proviene de los registros técnicos de la base de conocimientos del sistema, no de Internet ni de conocimiento general.`);
  const ev = evid.find((s) => normalizar(s.etiqueta) === 'evidencia utilizada');
  if (ev) b.partes.push(`Según esos registros técnicos: ${limpiarTextoKb(ev.texto).split('\n').filter(Boolean).slice(0, 2).join(' ')}`);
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
