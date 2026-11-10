import { normalizar } from '../conocimiento/texto';
import { fechaCorta, fechaHora } from '../datos/fechas';
import { AnalisisSensor, clasificar } from '../datos/sensores';
import { Borrador, nuevoBorrador } from './borrador';
import { algunoCoincide, valorConUnidad } from './comprension';
import { Intencion } from './intencion';
import { citar, citarDatos, comoLista, SeccionKb, seccionPorEtiqueta } from './kb-consultas';
import { EntradaPlan, num, plantilla } from './plan-comun';

const CLASE: Record<string, string> = { favorable: 'favorable', aceptable: 'aceptable', desfavorable: 'desfavorable', critica: 'crítica' };

function antiguedad(h: number): string {
  if (h < 1) return 'hace menos de una hora';
  if (h < 48) return `hace ${h} ${h === 1 ? 'hora' : 'horas'}`;
  return `hace ${Math.floor(h / 24)} días`;
}

/** Una línea por sensor con lo ya calculado (nunca estima). */
export function lineaSensor(a: AnalisisSensor): string {
  const nombre = a.nombre.charAt(0).toUpperCase() + a.nombre.slice(1);
  if (a.sinDatos || !a.ultima) return `- ${nombre}: el sensor no registra información.`;
  const ult = `última lectura ${num(a.ultima.valor, a.unidad)} el ${fechaHora(a.ultima.fecha)} (${antiguedad(a.ultima.horas)})${a.vigente ? '' : ', dato no actualizado'}`;
  if (a.sinRango) return `- ${nombre}: ${ult}. La base de conocimientos no tiene un rango técnico validado para esta variable, por lo que no se interpreta como riesgo.`;
  const dia = a.serie[a.serie.length - 1];
  const tend = a.tendencia === 'insuficiente' ? '' : ` Tendencia en ${a.serie.length} días: ${a.tendencia === 'sube' ? 'en aumento' : a.tendencia === 'baja' ? 'en descenso' : 'estable'}.`;
  return `- ${nombre}: promedio de ${num(dia.promedio, a.unidad)} el ${fechaCorta(dia.dia)}; ${ult}. Clasificación: ${CLASE[a.clasificacion] ?? a.clasificacion}, ${a.motivo}.${tend}`;
}

function nombreLote(ent: EntradaPlan, id: number) {
  const l = ent.lotes.find((x) => x.id === id);
  return l ? `${l.nombre} (${l.codigo})` : `lote ${id}`;
}

function recomendacion(ent: EntradaPlan, b: Borrador, etiqueta: string) {
  const s = seccionPorEtiqueta(ent.kb, etiqueta);
  if (!s) return null;
  citar(b, [s]);
  const acciones = s.texto.split('\n').filter((l) => /^\s*-/.test(l)).join('\n');
  return acciones ? comoLista(acciones, 4) : null;
}

/** Riesgo fungoso, temperatura fuera de rango y relación con los registros (9_REGLAS_SENSORES.md). */
function interpretar(ent: EntradaPlan, b: Borrador, ss: AnalisisSensor[]) {
  const rangos = ent.kb.rangos.variables;
  const hum = ss.filter((s) => s.tipo === 'HUMEDAD' && s.vigente && !s.sinRango);
  const temp = ss.filter((s) => s.tipo === 'TEMPERATURA' && s.vigente && !s.sinRango);
  const humMala = hum.filter((s) => s.clasificacion === 'desfavorable' || s.clasificacion === 'critica');
  if (humMala.length && rangos.HUMEDAD?.umbral_riesgo_fungoso) {
    b.partes.push(`Según la base de conocimientos: "${rangos.HUMEDAD.umbral_riesgo_fungoso.cita}". Estas condiciones indican un riesgo de enfermedades fungosas; no confirman que estén presentes.`);
    const rec = recomendacion(ent, b, 'alerta 1');
    if (rec) b.partes.push(`Recomendación preventiva de la base de conocimientos:\n${rec}`);
    const s06 = ent.kb.fragmentos.find((f) => f.archivo === ent.kb.rangos.fuente && f.entidad === 'Humedad relativa');
    if (s06) citar(b, [{ etiqueta: 'Humedad elevada', texto: '', fragmento: s06 }]);
  } else if (hum.length) {
    b.partes.push('La humedad relativa registrada no supera de forma persistente el umbral de riesgo; el riesgo de enfermedades fungosas asociado a la humedad es bajo.');
  }
  const tempMala = temp.filter((s) => s.clasificacion === 'desfavorable' || s.clasificacion === 'critica');
  if (tempMala.length) {
    const rec = recomendacion(ent, b, 'alerta 2');
    b.partes.push(`La temperatura está fuera del rango documentado. ${rec ? `La base de conocimientos recomienda:\n${rec}` : ''}`.trim());
  }
  const registradas = (ent.datos?.resumen?.activas ?? []).filter((a) => a.tipo === 'ENFERMEDAD');
  if (registradas.length) {
    b.registradas.push(...registradas.map((a) => a.nombre));
    b.partes.push(`Según los registros del sistema, el lote tiene afectaciones activas confirmadas: ${[...new Set(registradas.map((a) => a.nombre))].join(', ')}. Los datos ambientales no cambian esos registros.`);
  }
  if (ss.length && !ss.some((s) => s.vigente)) {
    b.limitaciones.push(`Las lecturas disponibles no son recientes (la última es del ${fechaCorta(ss.map((s) => s.ultima?.fecha ?? '1970-01-01').sort().pop()!)}); no reflejan las condiciones actuales.`);
  }
}

export function planSensores(ent: EntradaPlan, intencion: Intencion = 'sensores'): Borrador {
  const b = nuevoBorrador(intencion, { lote: ent.lote });
  const cfg = ent.kb.ajustes.intenciones ?? {};
  const txt = ent.pregunta.normal;
  const rangos = ent.kb.rangos.variables;

  // Variables que el sistema no mide (humedad del suelo, viento…): se aclara y no se inventa un valor.
  const noMedida = Object.entries((cfg.variables_no_monitoreadas ?? {}) as Record<string, string>).find(([p]) => txt.includes(normalizar(p)));
  if (noMedida) {
    b.partes.push(`El sistema no registra la ${noMedida[1]} como variable: los sensores registrados miden temperatura ambiente, humedad relativa del aire y pH, y la base de conocimientos solo tiene rangos para temperatura y humedad relativa. Por eso no es posible indicar un valor de ${noMedida[1]}.`);
    b.cierre = '¿Desea consultar la temperatura o la humedad relativa registradas?';
    b.sugerencias = [`Condiciones ambientales de ${ent.lote ? `${ent.lote.nombre} (${ent.lote.codigo})` : 'los lotes'}`];
    return b;
  }

  // Valor escrito por el usuario ("¿qué significa que la humedad esté en 92 %?").
  const v = valorConUnidad(ent.pregunta.original);
  if (v) {
    const tipo = v.unidad === '%' ? 'HUMEDAD' : v.unidad === 'pH' ? 'PH' : 'TEMPERATURA';
    const r = rangos[tipo];
    b.extraContexto.push(String(v.valor));
    if (!r || r.sin_rango_validado) {
      b.partes.push(`La base de conocimientos aún no tiene rangos técnicos validados para el ${r?.nombre ?? 'esa variable'} en el cultivo de guanábana de esta granja. Por eso no es posible interpretar el valor de ${num(v.valor)} como un riesgo fitosanitario ni como un problema.`);
      b.partes.push('Se recomienda consultar al técnico responsable, que debe confirmar los rangos aplicables.');
      const s = ent.kb.fragmentos.find((f) => f.archivo === ent.kb.rangos.fuente);
      if (s) citar(b, [{ etiqueta: 'Variables utilizadas', texto: '', fragmento: s }]);
    } else {
      const c = clasificar(r, v.valor, [{ dia: 'x', promedio: v.valor, min: v.valor, max: v.valor, n: 1 }]);
      const ref = r.rango_recomendado ?? r.rango_habitual!;
      b.partes.push(`Un valor de ${num(v.valor, r.unidad)} de ${r.nombre} está ${c?.motivo ?? 'sin clasificar'}; con una sola lectura la condición se clasifica como ${CLASE[c?.clasificacion ?? ''] ?? 'sin clasificar'}. El rango de referencia de la base de conocimientos es de ${ref.min} a ${ref.max} ${r.unidad}.`);
      if (tipo === 'HUMEDAD' && r.umbral_riesgo_fungoso && v.valor > r.umbral_riesgo_fungoso.valor) {
        b.partes.push(`Según la base de conocimientos: "${r.umbral_riesgo_fungoso.cita}". Un valor aislado no confirma ninguna enfermedad; el riesgo aumenta si se mantiene varios días.`);
        const rec = recomendacion(ent, b, 'alerta 1');
        if (rec) b.partes.push(`Recomendación preventiva:\n${rec}`);
      }
      const frag = ent.kb.fragmentos.find((f) => f.archivo === ent.kb.rangos.fuente && f.entidad && normalizar(r.nombre).startsWith(normalizar(f.entidad)));
      if (frag) citar(b, [{ etiqueta: r.rango_recomendado ? 'Rango recomendado' : 'Rango habitual', texto: '', fragmento: frag }]);
    }
  }

  // Pregunta por el rango ideal, sin datos del lote.
  if (!v && algunoCoincide(txt, ['ideal', 'recomendad*', 'rango*', 'optim*', 'normal'])) {
    const lineas: string[] = [];
    for (const r of Object.values(rangos)) {
      if (r.sin_rango_validado) lineas.push(`- ${r.nombre}: sin rango técnico validado en la base de conocimientos.`);
      else if (r.rango_recomendado) lineas.push(`- ${r.nombre}: rango recomendado de ${r.rango_recomendado.min} a ${r.rango_recomendado.max} ${r.unidad}.`);
      else if (r.rango_habitual) lineas.push(`- ${r.nombre}: rango habitual de ${r.rango_habitual.min} a ${r.rango_habitual.max} ${r.unidad}${r.umbral_riesgo_fungoso ? `; por encima del ${r.umbral_riesgo_fungoso.valor} ${r.unidad} durante varios días aumenta el riesgo de enfermedades fungosas` : ''}.`);
    }
    b.partes.push(`Según la base de conocimientos:\n${lineas.join('\n')}`);
    for (const f of ent.kb.fragmentos.filter((x) => x.archivo === ent.kb.rangos.fuente && x.entidad)) citar(b, [{ etiqueta: 'Rangos', texto: '', fragmento: f } as SeccionKb]);
  }

  // Si el usuario dio un valor y no pidió un lote, se responde sobre ese valor sin listar todos los sensores.
  const ss = v && !ent.lote ? [] : ent.datos?.sensores ?? [];
  if (ent.datos?.sensores && !(v && !ent.lote)) {
    if (!ss.length) b.limitaciones.push(ent.lote ? `${ent.lote.nombre} no tiene sensores registrados, por lo que no existen mediciones ambientales disponibles.` : 'No existen mediciones ambientales disponibles.');
    else {
      const lotes = [...new Set(ss.map((s) => s.loteId))];
      for (const id of lotes) {
        const del = ss.filter((s) => s.loteId === id);
        const lineas = del.map(lineaSensor);
        b.partes.push(`Según los sensores registrados en ${nombreLote(ent, id)}:\n${lineas.join('\n')}`);
        b.hechos.push(...lineas);
        citarDatos(b, `Sensores de ${nombreLote(ent, id)}`);
      }
      b.extraContexto.push(...ss.map((s) => JSON.stringify(s)));
      interpretar(ent, b, ss);
    }
  }
  b.limitaciones.push(...(ent.datos?.avisos ?? []).filter((a) => !b.limitaciones.includes(a)));
  b.cierre = ent.textos.cierres[intencion] ?? ent.textos.cierres.sensores;
  const lote = ent.lote ? `${ent.lote.nombre} (${ent.lote.codigo})` : 'el lote';
  b.sugerencias = (ent.textos.sugerencias[intencion] ?? []).map((s: string) => plantilla(s, { lote }));
  return b;
}

/** "¿Existe riesgo de enfermedades?": sensores + historial, con nivel de riesgo (bajo, moderado, alto). */
export function planRiesgo(ent: EntradaPlan): Borrador {
  const b = planSensores(ent, 'riesgo');
  const ss = (ent.datos?.sensores ?? []).filter((s) => s.vigente && s.riesgo);
  const orden = ['bajo', 'moderado', 'alto'];
  const nivel = ss.map((s) => s.riesgo!).sort((a, c) => orden.indexOf(c) - orden.indexOf(a))[0];
  const r = ent.datos?.resumen;
  const factores: string[] = [];
  if (r) {
    if (r.activas.length) factores.push(`${r.activas.length} afectación(es) activa(s) registradas en el lote`);
    for (const x of r.reincidencias) factores.push(`${x.nombre} registrada ${x.veces} veces (posible reincidencia)`);
  }
  if (nivel) {
    b.partes.unshift(`Después de analizar la humedad relativa, la temperatura y el historial fitosanitario, se identifica un riesgo ${nivel} de enfermedades fungosas por las condiciones ambientales actuales. Este análisis no confirma la presencia de ninguna enfermedad.`);
    b.hechos.push(`Riesgo por humedad: ${nivel} (clasificación propuesta, pendiente de validar con el técnico).`);
  } else {
    b.partes.unshift('No es posible estimar el riesgo ambiental actual porque no hay lecturas recientes de humedad relativa con rango validado.');
  }
  if (factores.length) b.partes.push(`Otros factores del historial considerados:\n${factores.map((f) => `- ${f}`).join('\n')}`);
  b.partes.push('Se recomienda intensificar el monitoreo durante los próximos días antes de decidir cualquier aplicación.');
  return b;
}
