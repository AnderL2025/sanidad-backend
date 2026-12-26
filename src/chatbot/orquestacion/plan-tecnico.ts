import { buscarEntidades, EntidadKb } from '../conocimiento/lexico';
import { distancia, esVacia, normalizar, tokens, toleranciaPara } from '../conocimiento/texto';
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
    // Orden de la guía (regla 2 de 10_RECOMENDACIONES.md): lo preventivo antes que lo correctivo.
    tratamiento: ['Prácticas preventivas', 'Control cultural', 'Control biológico', 'Control químico', 'Tratamiento recomendado'],
    causas: ['Condiciones favorables'],
    confusion: ['Diagnóstico diferencial', 'Con qué se confunde'],
  },
  PRODUCTO: {
    definicion: ['Tipo de producto', 'Ingrediente activo', 'Ingredientes activos', 'Grupo químico', 'Modo de acción', 'Enfermedades que controla', 'Enfermedades que ayuda a prevenir', 'Plagas que controla', 'Plaga que controla', 'Dosis confirmada en la granja', 'Frecuencia de aplicación', 'Forma de aplicación', 'Recomendaciones', 'Compatibilidad'],
    sintomas: [],
    // «¿Qué ayuda a prevenir el mancozeb?»: lo que la ficha dice que previene (no «cómo prevenir el mancozeb»).
    prevencion: ['Enfermedades que ayuda a prevenir'],
    causas: [],
    confusion: [],
    // «¿Para qué sirve…?», «¿cómo se aplica…?»: qué controla va justo después del tipo de producto.
    tratamiento: ['Tipo de producto', 'Enfermedades que controla', 'Plagas que controla', 'Plaga que controla', 'Enfermedades que ayuda a prevenir', 'Uso', 'Uso confirmado en la granja', 'Ingrediente activo', 'Ingredientes activos', 'Dosis confirmada en la granja', 'Frecuencia de aplicación', 'Forma de aplicación', 'Momento de aplicación', 'Recomendaciones', 'Compatibilidad'],
  },
  PRACTICA: {
    definicion: ['Descripción', 'Recomendaciones', 'Métodos utilizados', 'Momento recomendado', 'Beneficios', 'Observaciones'],
    sintomas: [],
    prevencion: ['Descripción', 'Recomendaciones', 'Métodos utilizados', 'Momento recomendado', 'Beneficios'],
    tratamiento: ['Descripción', 'Recomendaciones', 'Métodos utilizados', 'Momento recomendado'],
    causas: ['Descripción', 'Beneficios'],
    confusion: [],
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

export function restringidosEn(ent: EntradaPlan, texto: string): string[] {
  const lista: { nombre: string; alias?: string[] }[] = ent.kb.ajustes.validacion?.productos_restringidos ?? [];
  const n = ` ${normalizar(texto)} `;
  // Alias: otras escrituras y marcas del mismo ingrediente («metil paration», «lorsban»); solo para advertir.
  const esta = (x: string) => (normalizar(x).length >= 7 ? n.includes(normalizar(x)) : n.includes(` ${normalizar(x)} `));
  return lista.filter((r) => [r.nombre, ...(r.alias ?? [])].some(esta)).map((r) => r.nombre);
}

/** Productos registrados en la base de conocimientos para una enfermedad o plaga. */
function productos(ent: EntradaPlan, b: Borrador, e: EntidadKb) {
  const prods = productosPara(ent.kb, e);
  if (!prods.length) {
    b.partes.push(`Para ${conArticulo(e.nombre)} no hay un producto fitosanitario específico registrado; el manejo se basa en prácticas preventivas y culturales.`);
    return;
  }
  const frases: string[] = [];
  const prohibidos = new Set<string>();
  let agrocalidad: string | null = null;
  for (const p of prods) {
    const val = (et: string[]) => p.secciones.find((s) => et.includes(normalizar(s.etiqueta)))?.texto;
    const todo = p.secciones.map((s) => s.texto).join(' ') + ' ' + p.entidad.nombreCompleto;
    if (p.restringido) {
      for (const n of restringidosEn(ent, todo)) prohibidos.add(n);
      if (!restringidosEn(ent, todo).length) prohibidos.add(p.entidad.nombre);
      const rec = val(['recomendaciones']);
      const conAgro = rec ? limpiarTextoKb(rec).split(/(?<=[.!?])\s+/).find((o) => /Agrocalidad/.test(o)) : undefined;
      if (conAgro && !agrocalidad) agrocalidad = conAgro.replace(/^.*?,\s*(el técnico responsable)/, 'El técnico responsable');
      citar(b, p.secciones.filter((s) => ['recomendaciones', 'ingredientes activos y dosis segun fuente academica'].includes(normalizar(s.etiqueta))));
      // Un producto con varios ingredientes puede tener alguno permitido (p. ej. permetrina junto a triclorfón).
      const permitidos = ingredientesPermitidos(val(['ingredientes activos y dosis segun fuente academica']));
      if (!permitidos.length) continue;
    }
    const tipo = val(['tipo de producto']);
    const ia = val(['ingrediente activo', 'composicion']);
    const dosis = val(['dosis confirmada en la granja']);
    const academicos = ingredientesPermitidos(val(['ingredientes activos y dosis segun fuente academica']));
    for (const n of restringidosEn(ent, val(['ingredientes activos y dosis segun fuente academica']) ?? '')) prohibidos.add(n);
    const tipoTxt = tipo ? limpiarTextoKb(tipo).replace(/\.$/, '').toLowerCase() : '';
    const dosisEnComposicion = !!ia && /\d+\s*(cc|ml|l|g|kg|litros?|gramos?)\b/i.test(ia);
    // "el Difenoconazol 250 EC", "los insecticidas para perforador…", "el malatión con aceite blanco".
    const marca = /\d|\b[A-Z]{2,}\b/.test(p.entidad.nombre);
    const nom = marca ? p.entidad.nombre : p.entidad.nombre.charAt(0).toLowerCase() + p.entidad.nombre.slice(1);
    const plural = /^\p{L}+s\b/iu.test(p.entidad.nombre) && !marca;
    let f = `${plural ? 'los' : 'el'} ${nom}${tipoTxt ? ` (${tipoTxt})` : ''}`;
    if (academicos.length) f += `: ${unirLista(academicos).replace(/ y ([^y]+)$/, ' o $1')}. Son dosis de la literatura técnica y hay que confirmarlas con el responsable técnico`;
    else if (ia) f += `: ${dosisEnComposicion ? '' : 'ingrediente activo '}${limpiarTextoKb(ia).replace(/\.$/, '').replace(/^\w/, (c) => c.toLowerCase())}`;
    if (dosis) f += `, con una dosis confirmada en la granja de ${limpiarTextoKb(dosis).replace(/\.$/, '')}`;
    else if (!dosisEnComposicion && !academicos.length) f += ', sin dosis registrada';
    f += '.';
    const momento = val(['momento de aplicacion']);
    // Cuándo aplicar: solo la primera parte ("La primera aplicación se realiza en el momento del cuajado del fruto.").
    if (momento) f += ` ${limpiarTextoKb(momento).split(/(?<=[.!?])\s+/)[0].replace(/;.*$/, '.').replace(/\.?$/, '.')}`;
    const evid = val(['evidencia utilizada']);
    if (evid && /no se registra evidencia de uso confirmado/i.test(evid)) f += ' Su uso no está confirmado en la granja; hay que validarlo con el técnico.';
    frases.push(f.trim());
    citar(b, p.secciones.filter((s) => ['tipo de producto', 'ingrediente activo', 'ingredientes activos y dosis segun fuente academica', 'dosis confirmada en la granja', 'momento de aplicacion', 'enfermedades que controla', 'plagas que controla', 'plaga que controla', 'enfermedades que ayuda a prevenir'].includes(normalizar(s.etiqueta))));
  }
  if (frases.length) b.partes.push(`Lo registrado para ${conArticulo(e.nombre)} ${frases.length === 1 ? (frases[0].startsWith('los ') ? 'son' : 'es') : 'es'} ${frases.join(' ')}`);
  if (prohibidos.size) {
    // La advertencia, en una sola frase (Fase 5 del pulido 2). Si no hay alternativa registrada, se dice quién elige una.
    const n = [...prohibidos];
    const lista = unirLista(n);
    b.advertencias.push(`${lista.charAt(0).toUpperCase()}${lista.slice(1)}: no ${n.length === 1 ? 'debe aplicarse porque está prohibido' : 'deben aplicarse porque están prohibidos'} o sin registro vigente en Ecuador.${agrocalidad && !frases.length ? ` ${agrocalidad}` : ''}`);
  }
}

/** "Permetrina: 0.75 cc por litro de agua." → "permetrina (0.75 cc por litro de agua)"; sin los prohibidos. */
function ingredientesPermitidos(texto: string | undefined): string[] {
  if (!texto) return [];
  // El filtro de prohibidos va sobre el texto original: la limpieza puede quitar justo la oración «NO RECOMENDADO…».
  return texto
    .split('\n')
    .filter((l) => !/no recomendad|prohibid|cancelad/i.test(l))
    .map((l) => limpiarTextoKb(l).trim())
    .filter((l) => /^[A-ZÁÉÍÓÚ][\wáéíóúñ ]+:\s*\d/.test(l))
    .map((l) => {
      const [n, d] = l.split(/:\s*/, 2);
      return `${n.toLowerCase()} (${d.replace(/\.$/, '')})`;
    });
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
    b.sugerencias = e.tipo === 'PRODUCTO'
      ? [`¿Para qué sirve ${conArticulo(e.nombre)}?`, `¿Cómo se aplica ${conArticulo(e.nombre)}?`]
      : m.opciones.map((o: any) => plantilla(o.texto, { entidad: conArticulo(e.nombre) }));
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
      // Producto, ingrediente, dosis tal como está en la base, cuándo aplicar y prohibidos en una frase; antes, lo
      // preventivo (Fase 5 del pulido 2). Unas 90 palabras.
      const prev = visibles(ent, seccionesDe(ent.kb, e, ['Prácticas preventivas']))[0];
      const primera = prev ? limpiarTextoKb(prev.texto).split('\n').map((l) => l.replace(/^\s*[•\-–]\s*/, '').replace(/\.$/, '').trim()).find(Boolean) : null;
      productos(ent, b, e);
      // Lo que se preguntó (los productos) va primero y no se recorta; después, el recordatorio de lo preventivo.
      b.datosUsados.protegidas = [...b.partes];
      b.partes.push(`Recuerda que antes van las prácticas preventivas${primera ? `, como ${primera.charAt(0).toLowerCase()}${primera.slice(1)}` : ''}; los productos químicos son un complemento.`);
      if (prev) citar(b, [prev]);
      b.datosUsados.tope = 110;
      b.sinCierre = true;
    } else {
      // Orden de la guía con una frase de por qué (Fase 7 del consolidado; regla 2 de 10_RECOMENDACIONES.md).
      b.partes.push(`Para ${conArticulo(e.nombre)}, el orden es: primero lo preventivo, luego el manejo cultural y, al final, los productos químicos. Va así porque lo preventivo evita que el problema avance o vuelva; los productos son un complemento cuando eso no alcanza.`);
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
  } else if (!ss.length && aspecto === 'confusion') {
    // La guía no trae «con qué se confunde»: se dice y se ofrece lo que sí hay (síntomas) para comparar; no se inventa.
    b.partes.push(`La guía no dice con qué se puede confundir ${conArticulo(e.nombre)}. Lo que sí puedo darte son sus síntomas, para que los compares con lo que ves; si tienes dudas, que lo confirme el ingeniero o el docente.`);
    b.sugerencias = [`Síntomas de ${conArticulo(e.nombre)}`];
    b.sinCierre = true;
    // Respuesta fija: sin sección no hay nada que redactar, y el modelo no debe rellenar el hueco (con el modelo real
    // inventó «manchas negras con halo, pudrición de frutos» para la alternariosis; Fase 8 del consolidado).
    b.fija = true;
    return b;
  } else if (!ss.length && g === 'PRODUCTO' && aspecto === 'prevencion') {
    b.partes.push(`La guía no indica qué enfermedades ayuda a prevenir ${e.nombre}. Si quieres, te cuento para qué se usa.`);
    b.sugerencias = [`¿Para qué sirve ${e.nombre}?`];
    b.sinCierre = true;
    b.fija = true;
    return b;
  } else if (!ss.length) {
    b.partes.push(`La guía no trae información de ${aspecto === 'sintomas' ? 'síntomas' : aspecto === 'causas' ? 'cuándo aparece' : 'ese tipo'} para ${e.nombre}.`);
    b.fija = true; // sin sección: el modelo no debe rellenar el hueco
  } else {
    // «¿Cuándo se aplica X?» sin momento ni frecuencia en la ficha: se dice antes de dar lo que sí recomienda.
    const pideMomento = g === 'PRODUCTO' && aspecto === 'tratamiento' && /\bcuando\b/.test(ent.pregunta.normal);
    const conMomento = ss.some((s) => /^(momento|frecuencia) de aplicacion$/.test(normalizar(s.etiqueta)));
    if (pideMomento && !conMomento) b.partes.push(`La guía no trae un momento de aplicación definido para ${e.nombre}; esto es lo que sí indica:`);
    const intro: Record<string, string> = {
      definicion: `Le cuento sobre ${nombre}.`,
      sintomas: `Así se reconoce ${conArticulo(e.nombre)}:`,
      prevencion: g === 'PRODUCTO' ? `${e.nombre} ayuda a prevenir:` : `Para prevenir ${conArticulo(e.nombre)}:`,
      tratamiento: '',
      causas: `${nombreEnFrase(e).replace(/ \(.*\)$/, '')} ${/s$/i.test(e.nombre.split(' ')[0]) && !/is$/i.test(e.nombre.split(' ')[0]) ? 'aparecen' : 'aparece'} sobre todo por esto:`,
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
  avisoProhibidoPreguntado(ent, b);
  b.cierre = t.cierres[aspecto] ?? t.cierres.consulta_tecnica;
  b.sugerencias = (t.sugerencias[aspecto] ?? []).map((s: string) => plantilla(s, { entidad: conArticulo(e.nombre), lote: ent.lote?.nombre ?? 'el lote' }));
  if (g === 'PRODUCTO') {
    // Un producto no tiene «síntomas» ni se «previene»: cierre y sugerencias propios de un producto.
    const corto = e.nombre.replace(/\s+\d+\s*(EC|SC|WP|WG|SL|SP)$/i, '').replace(/\s+spp?\.?$/i, '');
    b.cierre = '¿Quieres saber para qué se usa o cómo se aplica?';
    b.sugerencias = [`¿Para qué sirve ${corto}?`, `¿Cómo se aplica ${corto}?`].filter((s) => s.length <= 40);
  }
  return b;
}

/**
 * «¿Puedo usar clorpirifos?»: si la pregunta nombra un producto prohibido, lo primero que se responde es que no
 * (hallado por la verificación contra la BD, caso K09). La frase va protegida: el recorte nunca la quita.
 */
export function avisoProhibidoPreguntado(ent: EntradaPlan, b: Borrador): boolean {
  const n = restringidosEn(ent, ent.pregunta.original);
  if (!n.length) return false;
  const aviso = `No, ${unirLista(n)} no ${n.length === 1 ? 'debe usarse: está prohibido' : 'deben usarse: están prohibidos'} o sin registro vigente en Ecuador.`;
  b.partes.unshift(aviso);
  b.datosUsados.protegidas = [...((b.datosUsados.protegidas as string[]) ?? []), aviso];
  b.datosUsados.obligatorias = [...((b.datosUsados.obligatorias as object[]) ?? []), { regla: 'aviso_prohibido', patron: 'prohibid|sin registro vigente', detalle: 'debe decir primero que el producto preguntado está prohibido' }];
  return true;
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
/**
 * ¿La persona habla de SUS plantas o de un lote («mis plantas tienen manchas», «en el lote 2 hay…»)? Solo entonces se
 * conecta la descripción con las plantas ya registradas. «Manchas» o «fruto negro» a secas son una consulta de la guía:
 * no se agregan datos de la granja que no pidieron (Fase C.2 de la compuerta).
 */
export function hablaDeSusPlantas(ent: EntradaPlan): boolean {
  return /\b(mis?|tengo|tenemos|nuestr[oa]s?|mi lote|el lote|en el lote|lotes?)\b/.test(ent.pregunta.normal);
}

export function planSintomas(ent: EntradaPlan): Borrador {
  const t = ent.textos;
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote, aspecto: 'sintomas' });
  const previo = asistentePreguntoAntes(ent.historial) || guiado(ent) ? ultimoMensajeUsuario(ent.historial) : null;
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
  // Umbral: una ficha solo se ofrece si encaja con lo descrito (la parte de la planta Y un síntoma concreto), no por
  // una palabra suelta. Lo que no llega no se ofrece «de relleno».
  const organos = organosDe(consulta);
  const concretos = sintomasConcretos(consulta, patronesSintoma);
  const animal = animalNoRegistrado(ent, consulta);
  const encajan = animal ? [] : [...porEntidad.entries()].filter(([n]) => {
    const e = ent.kb.entidades.find((x) => x.nombreCompleto === n);
    return !!e && (nombraLaFicha(e, consulta) || encajaConDescripcion(ent, e, organos, concretos));
  });
  if (!encajan.length) {
    // Sin parte de la planta ni síntomas claros, primero se pregunta dónde lo ve (la guía paso a paso).
    if (!organos.length && !animal) return planGuia(ent);
    // «Hay un bicho en las hojas»: falta saber qué hace; se pregunta, sin ofrecer nada.
    if (!animal && !concretos.palabras.length && !concretos.comer) {
      const c = nuevoBorrador('consulta_tecnica', { lote: ent.lote, aspecto: 'sintomas' });
      c.partes.push(`Para saber si es algo que tengo registrado necesito un poco más: ¿cómo es lo que ves y qué daño hace en ${unirLista(organos.map((o) => o.nombre))}? Por ejemplo, manchas, huecos, partes comidas o algo blanco como algodón.`);
      c.datosUsados.aclaracion = true;
      c.sinCierre = true;
      return c;
    }
    return planSinCoincidencia(ent, organos, animal);
  }
  const orden = encajan.sort((a, c) => c[1] - a[1]);
  const tope = orden[0][1];
  const candidatos = orden.filter(([, p]) => p >= tope * 0.6).slice(0, 3);
  const entidades = candidatos
    .map(([n]) => ent.kb.entidades.find((e) => e.nombreCompleto === n))
    .filter((e): e is EntidadKb => !!e);
  const dominante = candidatos.length === 1 || candidatos[0][1] >= candidatos[1][1] * 1.5;
  const nivel = dominante ? (previo ? 'alta' : 'moderada') : 'baja';
  const tipos = new Set(entidades.map((e) => e.tipo));
  const clase = tipos.size > 1 ? 'enfermedades o plagas' : tipos.has('PLAGA') ? 'plagas' : 'enfermedades';
  b.partes.push(
    entidades.length > 1
      ? `Lo que describe puede deberse a varias ${clase}; solo con la descripción no puedo confirmar cuál es.`
      : `Lo que describe coincide con ${nombreConCientifico(entidades[0])}, aunque solo con la descripción no puedo confirmarlo; conviene inspeccionar la planta.`,
  );
  // Hipótesis en prosa, de más a menos probable, con lo que se ve según la base (sin afirmar el diagnóstico).
  entidades.forEach((e, i) => {
    const ss = visibles(ent, seccionesDe(ent.kb, e, ['Síntomas'])).slice(0, 1);
    citar(b, ss);
    const que = ss.length ? sintomasBreves(ss[0].texto, i === 0 ? 3 : 2) : null;
    const quien = conArticulo(e.nombre);
    const inicio = i === 0 ? (nivel !== 'baja' ? `Por lo que cuentas, lo más probable es ${quien}` : `Puede ser ${quien}`) : i === 1 ? `También podría ser ${quien}` : `O ${quien}`;
    b.partes.push(`${inicio}${que ? `: ${que}` : ''}.`);
  });
  // Conectar con las plantas ya registradas (sin confirmar nada por eso).
  const regs = (hablaDeSusPlantas(ent) ? ent.datos?.afectaciones ?? [] : []).filter((a) => (a.estado === 'ABIERTA' || a.estado === 'EN_SEGUIMIENTO') && entidades.some((e) => normalizar(a.nombre) === normalizar(e.nombre)));
  const protegidas = [INGENIERO];
  if (regs.length) {
    const r0 = regs[0];
    const ya = `En tus lotes ya hay ${r0.nombre.toLowerCase()} registrada en la planta ${r0.planta}; quizá sea una de esas plantas.`;
    b.partes.push(/^(el|los) /.test(conArticulo(r0.nombre)) ? ya.replace(' registrada ', ' registrado ') : ya);
    protegidas.push(b.partes[b.partes.length - 1]);
    b.hechos.push(...regs.map((a) => lineaAfectacion(a)));
    b.registradas.push(...regs.map((a) => a.nombre));
  }
  b.partes.push(INGENIERO);
  b.datosUsados.protegidas = protegidas;
  b.datosUsados.obligatorias = [{ regla: 'recomienda_ingeniero', patron: 'ingenier|docente encargad', detalle: 'en un diagnóstico debe recomendar que lo confirme el ingeniero o el docente encargado' }];
  const n = ent.pregunta.expandido;
  const clave = coincide(n, 'perforacion*') || coincide(n, 'orificio*') ? 'perforacion' : coincide(n, 'mancha*') ? 'mancha' : coincide(n, 'secamiento') || coincide(n, 'seca*') ? 'secamiento' : algunoCoincide(n, ['insecto*', 'larva*', 'bicho*', 'hormiga*']) ? 'insecto' : 'general';
  if (!previo && !guiado(ent)) {
    // Una sola pregunta, la que más distingue (la primera de la lista curada para ese síntoma).
    b.partes.push((t.preguntas_sintomas[clave] ?? t.preguntas_sintomas.general)[0]);
    b.datosUsados.aclaracion = true;
  }
  b.cierre = null;
  b.sinCierre = true;
  b.sugerencias = entidades.slice(0, 2).map((e) => `Síntomas de ${conArticulo(e.nombre)}`);
  return b;
}

/** Partes de la planta: cómo las dice la gente, cómo las nombra la ficha y cómo se dicen en la respuesta. */
const ORGANOS: { nombre: string; enPregunta: RegExp; enFicha: RegExp }[] = [
  { nombre: 'el fruto', enPregunta: /\b(frutos?|frutas?|frutillos?)\b/, enFicha: /\bfrut/ },
  { nombre: 'las hojas', enPregunta: /\b(hojas?|follaje|foliar)\b/, enFicha: /\b(hoja|foli)/ },
  { nombre: 'las flores', enPregunta: /\b(flor|flores|florales?|petalos?)\b/, enFicha: /\b(flor|floral|petalo)/ },
  { nombre: 'el tronco o las ramas', enPregunta: /\b(tronco|tallos?|ramas?|ramitas?|corteza|brotes?)\b/, enFicha: /\b(tronco|tallo|rama|corteza|brote)/ },
  { nombre: 'la raíz', enPregunta: /\b(raiz|raices|radicular|cuello)\b/, enFicha: /\b(raiz|raices|radicular|cuello)/ },
];
type Organo = (typeof ORGANOS)[number];

/** Las partes de la planta que nombra la descripción. */
export function organosDe(texto: string): Organo[] {
  const n = normalizar(texto);
  return ORGANOS.filter((o) => o.enPregunta.test(n));
}

/** «Bicho» o «insecto» dicen que hay algo, no qué le pasa a la planta: solos no son un síntoma. */
const SOLO_PRESENCIA = /^(bich|insect)/;
/** Comer o roer: el daño de una plaga, si la ficha lo describe así («se alimentan», «consumidas»). */
const COMER_PREGUNTA = /\b(come|comen|comio|comido|comida|comiendo|comer|comiendose|comiendoselas?|devora\w*|roe|roen|roido\w*|muerde\w*)\b/;
const COMER_FICHA = /\b(consum|aliment|come|comen|comid|devor|roe|roen|mastic)/;

/** Los síntomas concretos de la descripción (sin las palabras que solo dicen que hay un bicho). */
export function sintomasConcretos(texto: string, patrones: string[]): { palabras: string[]; comer: boolean } {
  const n = normalizar(texto);
  const palabras = [...new Set(n.split(' ').filter((w) => algunoCoincide(w, patrones) && !SOLO_PRESENCIA.test(w)).flatMap((w) => tokens(w)))];
  return { palabras, comer: COMER_PREGUNTA.test(n) };
}

/**
 * ¿La ficha encaja con lo descrito? Si se nombra una parte de la planta, la ficha debe afectarla («Órganos afectados»)
 * y sus «Síntomas» deben recoger al menos un síntoma concreto de la descripción. Sin parte de la planta, hacen falta dos.
 */
export function encajaConDescripcion(ent: EntradaPlan, e: EntidadKb, organos: Organo[], c: { palabras: string[]; comer: boolean }): boolean {
  if (organos.length) {
    const secc = seccionesDe(ent.kb, e, ['Órganos afectados']);
    const txt = normalizar((secc.length ? secc : seccionesDe(ent.kb, e, ['Síntomas'])).map((s) => s.texto).join(' '));
    if (!organos.some((o) => o.enFicha.test(txt))) return false;
  }
  const sintomas = seccionesDe(ent.kb, e, ['Síntomas']).map((s) => s.texto).join(' ');
  const sint = tokens(sintomas);
  const hallados = c.palabras.filter((w) => sint.some((t) => t === w || (toleranciaPara(w) > 0 && distancia(t, w, 1) <= 1))).length + (c.comer && COMER_FICHA.test(normalizar(sintomas)) ? 1 : 0);
  return hallados >= (organos.length ? 1 : 2);
}

/** «Prevención de la mancha blanca»: la descripción trae el nombre de la ficha (sus dos primeras palabras). */
function nombraLaFicha(e: EntidadKb, texto: string): boolean {
  const n = ` ${normalizar(texto)} `;
  return [e.nombre, ...e.alias].some((a) => {
    const inicio = normalizar(a).split(' ').filter((w) => !esVacia(w)).slice(0, 2).join(' ');
    return inicio.length >= 6 && n.includes(` ${inicio} `);
  });
}

/** Animales que la gente nombra al describir un daño y que no son plagas de la guía (solo trae insectos, ácaros y enfermedades). */
const ANIMALES = /\b(murcielagos?|pajaros?|pajaritos?|aves?|ratas?|raton(es)?|ardillas?|iguanas?|zarigueyas?|raposas?|zorros?|monos?|loros?|pericos?|gallinas?|perros?|culebras?|serpientes?|lagartijas?|sapos?|ranas?)\b/;
function animalNoRegistrado(ent: EntradaPlan, texto: string): string | null {
  const m = ANIMALES.exec(normalizar(texto));
  if (!m) return null;
  const nombres = normalizar(ent.kb.entidades.flatMap((e) => [e.nombre, ...e.alias]).join(' '));
  if (nombres.includes(m[1].replace(/s$/, ''))) return null;
  // Como lo escribió la persona (con su tilde).
  return `${texto} ${ent.pregunta.original}`.split(/[^\p{L}]+/u).find((w) => w !== normalizar(w) && normalizar(w) === m[1])?.toLowerCase() ?? m[1];
}

/** Nada llega al umbral: se dice así, qué hay registrado para esa parte de la planta, y que lo vea el ingeniero. */
function planSinCoincidencia(ent: EntradaPlan, organos: Organo[], animal: string | null): Borrador {
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote, aspecto: 'sintomas' });
  b.partes.push(
    animal
      ? `No tengo nada registrado que coincida con lo que describes: entre las plagas del cultivo no hay animales como «${animal}», solo insectos y ácaros.`
      : 'No tengo nada registrado que coincida con lo que describes.',
  );
  const deOrgano = (tipo: string) =>
    ent.kb.entidades.filter((e) => {
      if (e.tipo !== tipo) return false;
      if (!organos.length) return true;
      const txt = normalizar(seccionesDe(ent.kb, e, ['Órganos afectados']).map((s) => s.texto).join(' '));
      return organos.some((o) => o.enFicha.test(txt));
    });
  const enf = deOrgano('ENFERMEDAD');
  const pla = deOrgano('PLAGA');
  // Qué tipo de cosas hay para esa parte: cuántas de cada clase y un ejemplo (no la lista entera).
  const cuantas = (xs: EntidadKb[], uno: string, varios: string) =>
    xs.length ? `${xs.length === 1 ? `una ${uno}` : `${xs.length} ${varios}`}, como ${conArticulo(xs[0].nombre)}` : null;
  const donde = organos.length ? `Para ${unirLista(organos.map((o) => o.nombre))} tengo` : 'Tengo';
  const que = [cuantas(enf, 'enfermedad', 'enfermedades'), cuantas(pla, 'plaga', 'plagas')].filter(Boolean) as string[];
  if (que.length) b.partes.push(`${donde} registradas ${que.join(', y ')}; se reconocen por manchas, pudriciones, perforaciones o insectos pequeños sobre la planta, y lo que describes no se parece a ninguna.`);
  const recomendacion = 'Lo mejor es que lo vea el ingeniero o el docente encargado de la granja.';
  b.partes.push(recomendacion);
  b.datosUsados.protegidas = [recomendacion];
  b.datosUsados.tope = 160;
  b.datosUsados.sin_coincidencia = true;
  b.datosUsados.obligatorias = [{ regla: 'recomienda_ingeniero', patron: 'ingenier|docente encargad', detalle: 'si nada coincide debe recomendar al ingeniero o al docente encargado' }];
  b.cierre = null;
  b.sinCierre = true;
  return b;
}

export function planIncompleta(ent: EntradaPlan): Borrador {
  // Una pregunta a la vez, con opciones sencillas (Fase 4 del pulido 2): primero, dónde lo ve.
  return planGuia(ent);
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

/** La enfermedad o plaga cuyo nombre más se parece a una palabra desconocida ("antracnoss" → antracnosis). */
export function masParecida(ent: EntradaPlan): { palabra: string; entidad: EntidadKb } | null {
  const desconocidos = ent.kb.recuperador.terminosDesconocidos(ent.pregunta.sinModismos).filter((w) => w.length >= 5);
  let mejor: { palabra: string; entidad: EntidadKb; d: number } | null = null;
  for (const w of desconocidos) {
    for (const e of ent.kb.entidades.filter((x) => x.tipo === 'ENFERMEDAD' || x.tipo === 'PLAGA')) {
      for (const tok of e.alias.flatMap((a) => a.split(' ')).filter((x) => x.length >= 5)) {
        const d = distancia(w, tok, 2);
        if (d <= 2 && (!mejor || d < mejor.d)) mejor = { palabra: w, entidad: e, d };
      }
    }
  }
  return mejor ? { palabra: mejor.palabra, entidad: mejor.entidad } : null;
}

export function planDesconocido(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote });
  const parecida = masParecida(ent);
  if (parecida) {
    // No entiende la palabra: lo dice y ofrece lo que más se parece (Fase 4 del pulido 2).
    b.partes.push(`No conozco la palabra «${parecida.palabra}». ¿Te refieres a ${conArticulo(parecida.entidad.nombre)}?`);
    b.sugerencias = [`Síntomas de ${conArticulo(parecida.entidad.nombre)}`, `Prevención de ${conArticulo(parecida.entidad.nombre)}`];
    b.datosUsados.aclaracion = true;
    b.sinCierre = true;
    return b;
  }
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
  if (avisoProhibidoPreguntado(ent, b)) {
    b.partes.push('Si me dices para qué plaga o enfermedad es, te digo qué productos están registrados.');
    b.sinCierre = true;
    return b;
  }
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
  // La línea «Fuente: 01_CULTIVO.md…» se quita ANTES de limpiar (si no, la limpieza deja restos como «md.»).
  b.partes.push(`${g.termino}: ${limpiarTextoKb(g.definicion.replace(/\s*Fuente:[\s\S]*$/, '')).trim()}`);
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
 * El texto es fijo: el modelo no reescribe las opciones (muestra con el modelo real, K08).
 */
export function planOpciones(ent: EntradaPlan, d: Descripcion): Borrador {
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote, aspecto: 'sintomas', fija: true });
  const opciones = d.opciones
    .map((o) => ({ o, e: ent.kb.entidades.find((x) => normalizar(x.nombreCompleto).startsWith(normalizar(o.entidad))) }))
    .filter((x): x is { o: OpcionDescripcion; e: EntidadKb } => !!x.e);
  // Una oración por opción (frases cortas).
  const items = opciones.map(({ o, e }, i) => `${i + 1}) ${conArticulo(e.nombre)}: ${o.rasgo}.`);
  b.partes.push(`Por lo que cuentas, puede ser una de estas ${opciones.length === 2 ? 'dos' : 'tres'}. ${items.join(' ')}`);
  for (const { o, e } of opciones) {
    const f = ent.kb.fragmentos.find((x) => x.archivo === e.archivo && x.texto.includes(o.respaldo)) ?? ent.kb.fragmentos.find((x) => x.texto.includes(o.respaldo));
    if (f) citar(b, [{ etiqueta: f.secciones[0]?.etiqueta ?? f.bloque, texto: '', fragmento: f }]);
  }
  // Conectar con lo ya registrado en sus lotes.
  const regs = (hablaDeSusPlantas(ent) ? ent.datos?.afectaciones ?? [] : []).filter((a) => (a.estado === 'ABIERTA' || a.estado === 'EN_SEGUIMIENTO') && opciones.some(({ e }) => normalizar(a.nombre) === normalizar(e.nombre)));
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

/** Recomendación de confirmar con el ingeniero: una vez por respuesta de diagnóstico, nunca como muletilla. */
export const INGENIERO = 'Para estar seguros, conviene que lo revise el ingeniero o el docente encargado de la granja.';

/** Hasta 3 síntomas de la ficha en una frase ("manchas oscuras en hojas, pudrición de frutos y caída de flores"). */
export function sintomasBreves(texto: string, max = 3): string {
  const items = limpiarTextoKb(texto)
    .split('\n')
    .map((l) => l.replace(/^\s*[•\-–]\s*/, '').replace(/\.$/, '').trim())
    .filter(Boolean)
    .slice(0, max)
    .map((l) => l.charAt(0).toLowerCase() + l.slice(1));
  return unirLista(items);
}

const PARTES_GUIA: [string, string][] = [
  ['el fruto', 'fruto'],
  ['las hojas', 'hojas'],
  ['el tronco o las ramas', 'tronco ramas'],
  ['las flores', 'flores'],
];

/** ¿La pregunta es un paso de la guía ("Lo veo en el fruto", "En el fruto: huecos o perforaciones")? */
export function guiado(ent: EntradaPlan): boolean {
  return /^(lo veo )?en (el fruto|las hojas|el tronco o las ramas|las flores)\b/i.test(ent.pregunta.original.trim());
}

/**
 * Guía paso a paso cuando el usuario no sabe describir el problema (máximo 3 pasos): 1) ¿dónde lo ves?, 2) ¿qué ves?,
 * 3) orientación (planSintomas). Cada paso reconoce lo ya dicho y ofrece opciones sencillas.
 */
export function planGuia(ent: EntradaPlan): Borrador {
  const t = ent.pregunta.original.trim();
  // Pasos de la guía: texto fijo (el modelo no debe reescribir las opciones; muestra real K08).
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote, fija: true });
  b.datosUsados.aclaracion = true;
  b.sinCierre = true;
  const paso2 = /^lo veo en (el fruto|las hojas|el tronco o las ramas|las flores)\.?$/i.exec(t);
  if (paso2) {
    const parte = paso2[1].toLowerCase();
    const opciones = parte === 'las flores' ? ['se caen', 'tienen bichitos dentro'] : parte === 'el tronco o las ramas' ? ['huecos o aserrín', 'algo blanco como algodón', 'se secan'] : ['manchas negras o cafés', 'huecos o perforaciones', 'algo blanco como algodón'];
    b.partes.push(`Entiendo, lo ves en ${parte}. ¿Qué ves? ${opciones.map((o, i) => `${i + 1}) ${o}`).join(', ')}.`);
    b.sugerencias = opciones.map((o) => `En ${parte}: ${o}`);
    return b;
  }
  b.partes.push(`${ent.textos.incompleta.texto.replace(/:$/, '.')} ¿Dónde lo ves? ${PARTES_GUIA.map(([p], i) => `${i + 1}) en ${p}`).join(', ')}.`);
  b.sugerencias = PARTES_GUIA.map(([p]) => `Lo veo en ${p}`);
  return b;
}

/** «¿Puedo usar metilparatión?» sin otra ficha nombrada: primero que está prohibido; luego lo que sí puede orientar. */
export function planProhibido(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('consulta_tecnica', { lote: ent.lote });
  avisoProhibidoPreguntado(ent, b);
  const e = ent.entidad && (ent.entidad.tipo === 'PLAGA' || ent.entidad.tipo === 'ENFERMEDAD') ? ent.entidad : null;
  b.partes.push(e ? `Si quieres, te digo qué productos están registrados para ${conArticulo(e.nombre)}.` : 'Si me dices qué plaga o enfermedad quieres controlar, te digo qué productos están registrados para ella.');
  b.sinCierre = true;
  b.sugerencias = e ? [`Tratamiento de ${conArticulo(e.nombre)}`, '¿Qué productos están prohibidos?'] : ['¿Qué producto uso para la avispa?', '¿Qué productos están prohibidos?'];
  return b;
}
