import { normalizar } from '../conocimiento/texto';
import { diaLocal, diasEntre, fechaCorta, sumarDias } from '../datos/fechas';
import { AfectacionInfo, TareaHistorial } from '../datos/tipos';
import { Borrador, nuevoBorrador } from './borrador';
import { algunoCoincide, coincide } from './comprension';
import { Intencion } from './intencion';
import { citar, citarDatos, limpiarTextoKb, SeccionKb, seccionPorEtiqueta as seccionKb } from './kb-consultas';
import { delLote, diasTxt, EntradaPlan, insumoTxt, num, plantilla, unirLista } from './plan-comun';
import { lineaAfectacion } from './plan-tecnico';
import { lineaSensor } from './plan-sensores';

const ESTADOS: Record<string, string> = { PENDIENTE: 'pendiente', EN_PROCESO: 'en proceso', FINALIZADA: 'finalizada', CANCELADA: 'cancelada' };

function cierre(ent: EntradaPlan, b: Borrador, i: Intencion) {
  b.cierre = ent.textos.cierres[i] ?? null;
  const lote = ent.lote ? `${ent.lote.nombre} (${ent.lote.codigo})` : 'el lote';
  b.sugerencias = (ent.textos.sugerencias[i] ?? []).map((s: string) => plantilla(s, { lote, entidad: ent.entidad?.nombre ?? 'enfermedades fungosas' }));
}

/** Pide el lote con opciones numeradas (los activos). */
export function menuLote(ent: EntradaPlan, intencion: Intencion, candidatos = ent.lotes.filter((l) => l.estado === 'ACTIVO')): Borrador {
  const b = nuevoBorrador(intencion);
  b.menu = true;
  b.partes.push(ent.textos.menu_lote.pregunta);
  const base = ent.pregunta.original.replace(/[¿?]/g, '').trim();
  b.sugerencias = candidatos.slice(0, 8).map((l) => plantilla(ent.textos.menu_lote.plantilla, { consulta: base, lote: `${l.nombre} (${l.codigo})` }));
  return b;
}

export function seccionPorEtiqueta(ent: EntradaPlan, contiene: string): SeccionKb | null {
  return seccionKb(ent.kb, contiene);
}

function alertaKb(ent: EntradaPlan, b: Borrador, etiqueta: string, texto: string) {
  const s = seccionPorEtiqueta(ent, etiqueta);
  if (!s) return;
  const lineas = limpiarTextoKb(s.texto).split('\n').filter((l) => /^\s*-/.test(l)).map((l) => l.trim());
  b.advertencias.push(`${texto}${lineas.length ? ` La base de conocimientos recomienda: ${lineas.map((l) => l.replace(/^-\s*/, '').replace(/\.$/, '')).join('; ')}.` : ''}`);
  citar(b, [s]);
}

/** "¿Fue correcto lo que apliqué?" con un producto prohibido en los registros: se responde primero y sin validarlo (C10). */
function respuestaACorreccion(ent: EntradaPlan, b: Borrador) {
  const d = ent.datos?.discrepancias ?? [];
  if (!d.length || !algunoCoincide(ent.pregunta.normal, ['fue correct*', 'estuvo bien', 'hice bien', 'es correct*', 'esta bien', 'estuvo correct*'])) return;
  b.partes.push('Esa aplicación no puede considerarse correcta según la base de conocimientos: el registro del sistema se mantiene como un hecho, pero el producto aplicado está prohibido o sin registro vigente en Ecuador. Se recomienda informar al docente responsable y realizar una inspección del lote.');
}

export function planEstadoLote(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('estado_lote', { lote: ent.lote });
  const r = ent.datos?.resumen;
  const lote = ent.lote!;
  citarDatos(b, `Bitácora fitosanitaria de ${lote.nombre}`);
  respuestaACorreccion(ent, b);
  b.partes.push(`Estado fitosanitario de ${lote.nombre} (${lote.codigo}), según los registros del sistema:`);
  if (!r || r.total === 0) {
    b.partes.push(`No existen registros fitosanitarios para ${lote.nombre}.`);
  } else {
    const act = r.activas.map(lineaAfectacion);
    b.partes.push(
      r.activas.length
        ? `Afectaciones activas: ${r.activas.length} (${r.enfermedadesActivas} enfermedad(es) y ${r.plagasActivas} plaga(s)):\n${act.join('\n')}`
        : 'No hay afectaciones activas.',
    );
    b.hechos.push(...act);
    b.partes.push(`Afectaciones resueltas: ${r.resueltas}.`);
    if (r.tratamientos.length) {
      const t = r.tratamientos.slice(0, 3).map((x) => `- ${fechaCorta(x.dia)}: ${insumoTxt(ent.kb, x.insumo)}${x.dosis != null ? ` (${num(x.dosis)} ${x.unidad ?? ''})`.trimEnd() : ''} para ${x.objetivo} en ${x.planta}.`);
      b.partes.push(`Últimos tratamientos registrados:\n${t.join('\n')}`);
      b.hechos.push(...t);
    } else b.partes.push('No hay tratamientos registrados.');
    if (r.ultimoSeguimiento) {
      const s = `Último seguimiento: ${fechaCorta(r.ultimoSeguimiento.dia)}, ${r.ultimoSeguimiento.objetivo} en ${r.ultimoSeguimiento.planta}, resultado ${(r.ultimoSeguimiento.resultado ?? 'sin dato').toLowerCase().replace('_', ' ')}.`;
      b.partes.push(s);
      b.hechos.push(s);
    }
    b.registradas.push(...r.activas.map((a) => a.nombre));
    for (const x of r.reincidencias) alertaKb(ent, b, x.tipo === 'PLAGA' ? 'alerta 6' : 'alerta 5', `${x.nombre} se registró ${x.veces} veces en este lote (posible reincidencia).`);
    if (r.ultimaInspeccion) {
      const dias = diasEntre(r.ultimaInspeccion, ent.ahora);
      b.hechos.push(`Última inspección registrada: ${fechaCorta(r.ultimaInspeccion)} (hace ${diasTxt(dias)}).`);
      if (dias > 7) alertaKb(ent, b, 'alerta 3', `Han pasado ${dias} días desde la última inspección registrada (${fechaCorta(r.ultimaInspeccion)}).`);
    }
  }
  if (ent.datos?.sensores) {
    if (ent.datos.sensores.length) {
      b.partes.push(`Condiciones ambientales:\n${ent.datos.sensores.map((s) => lineaSensor(s)).join('\n')}`);
      b.extraContexto.push(...ent.datos.sensores.map((s) => JSON.stringify(s)));
      citarDatos(b, `Sensores de ${lote.nombre}`);
    }
  }
  if (ent.datos?.labores?.ok) {
    const del = ent.datos.labores.labores.filter((l) => !l.lote || normalizar(l.lote).includes(normalizar(lote.nombre)) || normalizar(l.lote).includes(normalizar(lote.codigo)));
    if (del.length) b.partes.push(`Labores fitosanitarias pendientes:\n${del.map((l) => `- ${l.tipo}${l.fechaInicio ? ` (${fechaCorta(l.fechaInicio)})` : ''}${l.observacion ? `: ${l.observacion}` : ''}`).join('\n')}`);
    citarDatos(b, 'Labores pendientes del ERP agronómico');
  }
  for (const d of ent.datos?.discrepancias ?? []) b.advertencias.push(d);
  b.limitaciones.push(...(ent.datos?.avisos ?? []).filter((a) => !b.limitaciones.includes(a)));
  cierre(ent, b, 'estado_lote');
  return b;
}

/** Periodo pedido en la pregunta ("mes pasado", "esta semana", "últimos 15 días"…). */
export function periodo(texto: string, ahora: Date): { desde: string; hasta: string; nombre: string } | null {
  const hoy = diaLocal(ahora);
  const [y, m] = hoy.split('-').map(Number);
  const mes = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, '0')}-01`;
  if (coincide(texto, 'mes pasado') || coincide(texto, 'ultimo mes') || coincide(texto, 'mes anterior')) {
    const [py, pm] = m === 1 ? [y - 1, 12] : [y, m - 1];
    return { desde: mes(py, pm), hasta: sumarDias(mes(y, m), -1), nombre: 'el mes pasado' };
  }
  if (coincide(texto, 'este mes')) return { desde: mes(y, m), hasta: hoy, nombre: 'este mes' };
  if (coincide(texto, 'semana pasada') || coincide(texto, 'ultima semana')) return { desde: sumarDias(hoy, -13), hasta: sumarDias(hoy, -7), nombre: 'la semana pasada' };
  if (coincide(texto, 'esta semana')) return { desde: sumarDias(hoy, -6), hasta: hoy, nombre: 'esta semana' };
  if (coincide(texto, 'este ano')) return { desde: `${y}-01-01`, hasta: hoy, nombre: 'este año' };
  const n = /ultimos (\d{1,3}) dias/.exec(texto);
  if (n) return { desde: sumarDias(hoy, -Number(n[1]) + 1), hasta: hoy, nombre: `los últimos ${n[1]} días` };
  return null;
}

function lineaTarea(t: TareaHistorial, kb?: EntradaPlan['kb']): string {
  const f = t.fechaFinalizacion ?? t.fechaInicio;
  const ins = t.insumos.length ? `; insumos: ${t.insumos.map((i) => `${kb ? insumoTxt(kb, i.nombre) : i.nombre}${i.cantidad != null ? ` ${num(i.cantidad)} ${i.unidad ?? ''}`.trimEnd() : ''}`).join(', ')}` : '';
  return `- ${f ? fechaCorta(f) : 'sin fecha'}: ${t.tipo} (${ESTADOS[t.estado] ?? t.estado.toLowerCase()})${t.observacion ? ` – ${t.observacion}` : ''}${ins}.`;
}

export function planHistorial(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('historial_lote', { lote: ent.lote });
  const lote = ent.lote!;
  const per = periodo(ent.pregunta.normal, ent.ahora);
  const enPeriodo = (dia: string | null) => !!dia && (!per || (dia >= per.desde && dia <= per.hasta));
  const h = ent.datos?.historial;
  respuestaACorreccion(ent, b);
  const realizadas = (h?.tareas ?? []).filter((t) => t.estado === 'FINALIZADA' && enPeriodo(diaLocal(t.fechaFinalizacion ?? t.fechaInicio ?? '1970-01-01')));
  b.partes.push(`Actividades registradas en ${lote.nombre} (${lote.codigo})${per ? ` durante ${per.nombre} (${fechaCorta(per.desde)} al ${fechaCorta(per.hasta)})` : ''}, según el contexto operativo entregado por la aplicación:`);
  if (h && h.origen !== 'bitacora') {
    citarDatos(b, `Historial de tareas de ${lote.nombre} (ERP agronómico, solo lectura)`);
    if (!realizadas.length) b.partes.push('No se encontraron actividades realizadas en ese periodo.');
    else {
      const det = realizadas.slice(0, 10).map((x) => lineaTarea(x, ent.kb));
      b.partes.push(`Tareas realizadas (${realizadas.length}), de la más reciente a la más antigua:\n${det.join('\n')}`);
      b.hechos.push(...det);
      if (realizadas.length > 10) {
        const porTipo = new Map<string, number>();
        realizadas.forEach((t) => porTipo.set(t.tipo, (porTipo.get(t.tipo) ?? 0) + 1));
        b.partes.push(`Resumen por tipo: ${[...porTipo].map(([k, v]) => `${k}: ${v}`).join(', ')}.`);
      }
    }
  }
  const tratos = (ent.datos?.resumen?.tratamientos ?? []).filter((t) => enPeriodo(t.dia));
  citarDatos(b, `Bitácora fitosanitaria de ${lote.nombre}`);
  if (tratos.length) {
    const t = tratos.map((x) => `- ${fechaCorta(x.dia)}: tratamiento de ${x.objetivo} en ${x.planta} con ${insumoTxt(ent.kb, x.insumo)}${x.dosis != null ? ` (${num(x.dosis)} ${x.unidad ?? ''})`.trimEnd() : ''}.`);
    b.partes.push(`Tratamientos registrados en la bitácora fitosanitaria:\n${t.join('\n')}`);
    b.hechos.push(...t);
  } else b.partes.push('No hay tratamientos registrados en la bitácora fitosanitaria en ese periodo.');
  for (const d of ent.datos?.discrepancias ?? []) b.advertencias.push(d);
  b.limitaciones.push(...(ent.datos?.avisos ?? []));
  cierre(ent, b, 'historial_lote');
  return b;
}

const TEXTO_COMPARACION: Record<string, string> = {
  similar: 'es similar al intervalo de la guía',
  mas_corto: 'es bastante más corto que el intervalo de la guía',
  mas_largo: 'es bastante más largo que el intervalo de la guía',
};

export function planFrecuencia(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('frecuencia_aplicaciones', { lote: ent.lote, entidad: ent.entidad });
  const lote = ent.lote!;
  const f = ent.datos?.frecuencia;
  citarDatos(b, `Historial de aplicaciones de ${lote.nombre}`);
  const sobre = f?.filtroEntidad ? ` para ${f.filtroEntidad}` : '';
  if (!f || !f.total.cantidad) {
    b.partes.push(`No existen aplicaciones fitosanitarias registradas${sobre} en ${lote.nombre}, por lo que no es posible calcular la frecuencia real.`);
  } else {
    const t = f.total;
    const lista = f.aplicaciones.map((a) => `- ${fechaCorta(a.dia)}: ${a.tipoTarea ?? 'tratamiento de la bitácora'}${a.insumos.length ? ` con ${a.insumos.map((x) => insumoTxt(ent.kb, x)).join(', ')}` : ''}${a.objetivo ? ` (para ${a.objetivo})` : ' (la tarea no especifica qué se trataba)'}.`);
    b.partes.push(`Según los registros del sistema, en ${lote.nombre} se realizaron ${t.cantidad} aplicación(es)${sobre} en ${t.dias.length} día(s) distinto(s):\n${lista.join('\n')}`);
    b.hechos.push(...lista);
    if (t.intervaloMedio != null) {
      const s = `Intervalos reales entre aplicaciones: ${t.intervalos.join(', ')} días; intervalo medio: ${num(t.intervaloMedio)} días. Última aplicación: ${fechaCorta(t.ultima!)} (${t.diasDesdeUltima === 0 ? 'hoy' : `hace ${diasTxt(t.diasDesdeUltima!)}`}).`;
      b.partes.push(s);
      b.hechos.push(s);
    } else {
      const s = `Solo hay una fecha de aplicación (${fechaCorta(t.ultima!)}, ${t.diasDesdeUltima === 0 ? 'hoy' : `hace ${diasTxt(t.diasDesdeUltima!)}`}); no es posible calcular un intervalo.`;
      b.partes.push(s);
      b.hechos.push(s);
    }
    for (const p of f.porProducto) {
      if (!p.guia) {
        b.partes.push(`Para ${p.producto}, la base de conocimientos no establece un intervalo de aplicación, por lo que no es posible compararlo con una frecuencia recomendada.`);
        continue;
      }
      const fr = seccionPorEtiqueta(ent, 'frecuencia de aplicacion');
      if (fr && fr.fragmento.entidad === p.guia.producto) citar(b, [fr]);
      if (p.guia.intervalo_dias == null) {
        b.partes.push(`Para ${p.producto}, la base de conocimientos indica: "${p.guia.cita}" Es decir, la guía no fija un intervalo, por lo que no corresponde compararlo con uno.`);
        if (p.guia.reinspeccion_dias != null && p.calculo.diasDesdeUltima != null && p.calculo.diasDesdeUltima < p.guia.reinspeccion_dias) {
          b.partes.push(`La última aplicación de ${p.producto} fue ${p.calculo.diasDesdeUltima === 0 ? 'hoy' : `hace ${diasTxt(p.calculo.diasDesdeUltima)}`}; según la guía, la reinspección se realiza aproximadamente a los ${p.guia.reinspeccion_dias} días. Se sugiere inspeccionar antes de repetir la aplicación.`);
        }
        continue;
      }
      if (p.comparacion === 'una_sola_aplicacion') {
        b.partes.push(`Para ${p.producto}, la guía indica un intervalo de ${p.guia.intervalo_dias} días, pero solo hay una aplicación registrada; no es posible comparar.`);
      } else if (TEXTO_COMPARACION[p.comparacion]) {
        b.partes.push(`Para ${p.producto}, la guía indica un intervalo de ${p.guia.intervalo_dias} días ("${p.guia.cita}"). El intervalo real medio (${num(p.calculo.intervaloMedio)} días) ${TEXTO_COMPARACION[p.comparacion]}.`);
        if (p.comparacion !== 'similar') {
          b.partes.push(`Sugerencia: revisar la frecuencia de aplicación de ${p.producto} con el docente responsable, quien puede ajustarla en la planificación del ERP. Yo no creo ni modifico tareas.`);
        }
      }
    }
    if (f.sinObjetivo > 0) b.limitaciones.push(`${f.sinObjetivo} tarea(s) de aplicación no especifican qué enfermedad o plaga se trataba; no es posible asociarlas a un problema concreto.`);
    if (f.origen === 'bitacora') b.limitaciones.push('El cálculo usa solo los tratamientos de la bitácora fitosanitaria; no incluye otras tareas del ERP.');
  }
  b.partes.push('Recuerde que la base de conocimientos prioriza el monitoreo y las prácticas preventivas antes de repetir aplicaciones químicas.');
  b.limitaciones.push(...(ent.datos?.avisos ?? []).filter((a) => !b.limitaciones.includes(a)));
  for (const d of ent.datos?.discrepancias ?? []) b.advertencias.push(d);
  cierre(ent, b, 'frecuencia_aplicaciones');
  return b;
}

export function planLabores(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('labores_pendientes', { lote: ent.lote });
  const l = ent.datos?.labores;
  if (!l?.ok) {
    b.partes.push('No fue posible consultar sus labores fitosanitarias pendientes en este momento.');
    const pend = (ent.datos?.historial?.tareas ?? []).filter((t) => t.estado === 'PENDIENTE' || t.estado === 'EN_PROCESO');
    if (ent.lote && pend.length) {
      const det = pend.slice(0, 8).map((x) => lineaTarea(x, ent.kb));
      b.partes.push(`Tareas pendientes registradas en ${ent.lote.nombre} (todas las aplicaciones, no solo las suyas):\n${det.join('\n')}`);
      b.hechos.push(...det);
      citarDatos(b, `Historial de tareas de ${ent.lote.nombre} (solo lectura)`);
    }
  } else {
    citarDatos(b, 'Labores pendientes del ERP agronómico');
    const lista = ent.lote ? l.labores.filter((x) => !x.lote || normalizar(x.lote).includes(normalizar(ent.lote!.nombre))) : l.labores;
    if (!lista.length) b.partes.push(`No tiene labores fitosanitarias pendientes${ent.lote ? ` en ${ent.lote.nombre}` : ''}.`);
    else {
      const det = lista.map((x) => `- ${x.tipo}${x.lote ? ` – ${x.lote}` : ''}${x.fechaInicio ? ` (desde ${fechaCorta(x.fechaInicio)})` : ''}, ${ESTADOS[x.estado] ?? x.estado.toLowerCase()}${x.observacion ? `: ${x.observacion}` : ''}.`);
      b.partes.push(`Sus labores fitosanitarias pendientes son:\n${det.join('\n')}`);
      b.hechos.push(...det);
    }
  }
  b.partes.push('Las labores las planifica el docente en el ERP agronómico; desde aquí solo se consultan.');
  b.limitaciones.push(...(ent.datos?.avisos ?? []));
  cierre(ent, b, 'labores_pendientes');
  return b;
}

export function planComparacion(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('comparacion_lotes');
  const c = (ent.datos?.comparacion ?? []).filter((x) => x.total > 0);
  citarDatos(b, 'Bitácora fitosanitaria de todos los lotes');
  if (!c.length) {
    b.partes.push('No existen registros fitosanitarios en ningún lote para comparar.');
  } else {
    const lineas = c.map((x) => `- ${x.nombre} (${x.codigo}): ${x.total} afectación(es) registradas (${x.enfermedades} de enfermedades y ${x.plagas} de plagas), ${x.activas} activa(s), ${x.tratamientos} tratamiento(s)${x.masFrecuente ? `; la más frecuente: ${x.masFrecuente}` : ''}.`);
    const top = c[0];
    const empate = c.length > 1 && c[1].total === top.total;
    b.partes.push(empate ? `Después de analizar los registros, varios lotes tienen la misma cantidad de afectaciones (${top.total}).` : `Después de analizar los registros, el lote con mayor cantidad de afectaciones es ${top.nombre} (${top.codigo}), con ${top.total}.`);
    b.partes.push(`Comparación de lotes (no incluye registros anulados):\n${lineas.join('\n')}`);
    b.hechos.push(...lineas);
    const sin = (ent.datos?.comparacion ?? []).filter((x) => x.total === 0).map((x) => x.nombre);
    if (sin.length) b.partes.push(`Sin registros fitosanitarios: ${sin.join(', ')}.`);
    ent = { ...ent, lote: ent.lotes.find((l) => l.id === top.loteId) ?? null };
  }
  cierre(ent, b, 'comparacion_lotes');
  return b;
}

export function planTendencias(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('tendencias');
  const per = periodo(ent.pregunta.normal, ent.ahora);
  const t = ent.datos?.tendencias ?? [];
  citarDatos(b, 'Bitácora fitosanitaria de todos los lotes');
  const desde = per?.desde ?? sumarDias(diaLocal(ent.ahora), -364);
  const tipo = coincide(ent.pregunta.normal, 'plaga*') ? 'plagas' : coincide(ent.pregunta.normal, 'enfermedad*') ? 'enfermedades' : 'enfermedades y plagas';
  if (!t.length) {
    b.partes.push(`No existen detecciones de ${tipo} registradas desde el ${fechaCorta(desde)}.`);
  } else {
    const lineas = t.slice(0, 6).map((x) => `- ${x.nombre}: ${x.veces} detección(es) en ${x.lotes.length} lote(s); la última el ${fechaCorta(x.ultima)}.`);
    const empate = t.length > 1 && t[1].veces === t[0].veces;
    b.partes.push(empate ? `Desde el ${fechaCorta(desde)}, varias ${tipo} empatan como las más frecuentes, con ${t[0].veces} detecciones cada una.` : `Desde el ${fechaCorta(desde)}, la más frecuente fue ${t[0].nombre}, con ${t[0].veces} detección(es).`);
    b.partes.push(`Frecuencia de ${tipo} registradas (sin anuladas):\n${lineas.join('\n')}`);
    b.hechos.push(...lineas);
    ent = { ...ent, entidad: ent.kb.entidades.find((e) => normalizar(e.nombre) === normalizar(t[0].nombre)) ?? ent.entidad };
  }
  cierre(ent, b, 'tendencias');
  return b;
}

const PESO_SEVERIDAD: Record<string, number> = { SEVERA: 3, MODERADA: 2, LEVE: 1 };

/** Prioridad: más severa, abierta antes que en seguimiento, detectada hace más tiempo. */
function masUrgente(a: AfectacionInfo, c: AfectacionInfo): number {
  return (
    (PESO_SEVERIDAD[c.severidad ?? ''] ?? 0) - (PESO_SEVERIDAD[a.severidad ?? ''] ?? 0) ||
    (a.estado === 'ABIERTA' ? 0 : 1) - (c.estado === 'ABIERTA' ? 0 : 1) ||
    a.fechaDeteccion.localeCompare(c.fechaDeteccion)
  );
}

/** "¿Qué plantas tengo enfermas?" sin lote elegido: resumen humano de todos los lotes y lo más urgente primero. */
export function planEstadoGeneral(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('estado_general');
  citarDatos(b, 'Bitácora fitosanitaria de todos los lotes');
  const activas = (ent.datos?.afectaciones ?? []).filter((a) => a.estado === 'ABIERTA' || a.estado === 'EN_SEGUIMIENTO').sort(masUrgente);
  const nombreLote = (id: number) => ent.lotes.find((l) => l.id === id)?.nombre ?? `lote ${id}`;
  if (!activas.length) {
    b.partes.push('Ahora mismo no hay plantas con problemas activos registrados en ningún lote. Todo lo que se detectó está resuelto o no hay detecciones.');
    b.cierre = ent.textos.cierres.estado_general ?? null;
    return b;
  }
  const porLote = new Map<number, AfectacionInfo[]>();
  for (const a of activas) porLote.set(a.loteId, [...(porLote.get(a.loteId) ?? []), a]);
  const plantas = new Set(activas.map((a) => a.planta)).size;
  b.partes.push(
    `Hay ${plantas} ${plantas === 1 ? 'planta con un problema activo' : 'plantas con problemas activos'} en ${porLote.size} ${porLote.size === 1 ? 'lote' : 'lotes'}.`,
  );
  const ordenLotes = [...porLote.entries()].sort((x, y) => masUrgente(x[1][0], y[1][0]));
  const frases = ordenLotes.slice(0, 4).map(([id, afs]) => {
    const items = afs.slice(0, 3).map((a) => `${a.nombre.toLowerCase()} en la planta ${a.planta}`);
    const mas = afs.length > 3 ? ` y ${afs.length - 3} más` : '';
    const n = nombreLote(id);
    return `${/^lote\b/i.test(n) ? `En el ${n}` : `En ${n}`} hay ${unirLista(items)}${mas}.`;
  });
  b.partes.push(frases.join(' '));
  if (ordenLotes.length > 4) b.partes.push(`Y hay ${ordenLotes.length - 4} lotes más con registros activos.`);
  const u = activas[0];
  const est = u.estado === 'ABIERTA' ? 'abierta' : 'en seguimiento';
  b.partes.push(
    `Lo más urgente es ${u.nombre.toLowerCase()} en la planta ${u.planta} (${nombreLote(u.loteId)}): severidad ${(u.severidad ?? 'sin dato').toLowerCase()}, ${est} desde el ${fechaCorta(u.fechaDeteccion)}. ` +
      (u.estado === 'ABIERTA' ? 'Conviene revisarla primero y registrar su seguimiento.' : 'Ya tiene seguimiento; conviene confirmar cómo evoluciona.'),
  );
  b.hechos.push(...activas.map((a) => `${a.nombre} | planta ${a.planta} | ${nombreLote(a.loteId)} | ${(a.severidad ?? '').toLowerCase()} | ${a.estado} | ${fechaCorta(a.fechaDeteccion)}`));
  b.registradas.push(...activas.map((a) => a.nombre));
  b.cierre = ent.textos.cierres.estado_general ?? null;
  const top = ent.lotes.find((l) => l.id === u.loteId);
  b.sugerencias = top ? [`Estado ${delLote(top.nombre)}`, `Historial de tratamientos ${delLote(top.nombre)}`] : [];
  return b;
}

