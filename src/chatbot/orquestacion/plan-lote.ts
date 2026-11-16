import { normalizar } from '../conocimiento/texto';
import { diaLocal, diasEntre, fechaCorta, sumarDias } from '../datos/fechas';
import { AfectacionInfo, TareaHistorial } from '../datos/tipos';
import { resumirLote } from '../datos/analisis';
import { Borrador, nuevoBorrador } from './borrador';
import { algunoCoincide, coincide } from './comprension';
import { Intencion } from './intencion';
import { accionesDeAlerta, citar, citarDatos, limpiarTextoKb, SeccionKb, seccionPorEtiqueta as seccionKb } from './kb-consultas';
import { conArticulo, delLote, diasTxt, EntradaPlan, insumoTxt, num, plantilla, unirLista } from './plan-comun';
import { lineaAfectacion } from './plan-tecnico';
import { describirSensores } from './plan-sensores';

const ESTADOS: Record<string, string> = { PENDIENTE: 'pendiente', EN_PROCESO: 'en proceso', FINALIZADA: 'finalizada', CANCELADA: 'cancelada' };

function cierre(ent: EntradaPlan, b: Borrador, i: Intencion) {
  b.cierre = ent.textos.cierres[i] ?? null;
  // Etiquetas cortas para los botones de la app (sin el código del lote).
  const lote = ent.lote ? ent.lote.nombre : 'el lote';
  b.sugerencias = (ent.textos.sugerencias[i] ?? []).map((s: string) => plantilla(s, { lote, entidad: ent.entidad ? conArticulo(ent.entidad.nombre) : 'enfermedades fungosas' }));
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
  const acciones = accionesDeAlerta(lineas.join('\n'));
  b.advertencias.push(`${texto}${acciones.length ? ` Conviene ${unirLista(acciones)}.` : ''}`);
  citar(b, [s]);
}

/** "¿Fue correcto lo que apliqué?" con un producto prohibido en los registros: se responde primero y sin validarlo (C10). */
function respuestaACorreccion(ent: EntradaPlan, b: Borrador) {
  const d = ent.datos?.discrepancias ?? [];
  if (!d.length || !algunoCoincide(ent.pregunta.normal, ['fue correct*', 'estuvo bien', 'hice bien', 'es correct*', 'esta bien', 'estuvo correct*'])) return;
  b.partes.push('No, esa aplicación no puede considerarse correcta: el producto que se aplicó está prohibido o sin registro vigente en Ecuador. El registro queda como constancia de lo que se hizo; lo recomendable es avisar al docente responsable y revisar el lote.');
}

export function planEstadoLote(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('estado_lote', { lote: ent.lote });
  const r = ent.datos?.resumen;
  const lote = ent.lote!;
  citarDatos(b, `Bitácora fitosanitaria de ${lote.nombre}`);
  respuestaACorreccion(ent, b);
  const enLote = /^lote\b/i.test(lote.nombre) ? `En el ${lote.nombre}` : `En ${lote.nombre}`;
  if (!r || r.total === 0) {
    b.partes.push(`${enLote} no hay registros fitosanitarios todavía.`);
  } else {
    const act = r.activas.map(lineaAfectacion);
    // Agrupado por problema y severidad; con el lote elegido sí van los códigos de planta (Fase 5 del pulido 2).
    b.partes.push(
      r.activas.length
        ? `${resumenDeLote(lote.nombre, [...r.activas].sort(masUrgente), true)}${r.resueltas ? ` Ya se ${r.resueltas === 1 ? 'resolvió 1 afectación' : `resolvieron ${r.resueltas} afectaciones`}.` : ''}`
        : `${enLote} no hay problemas activos.${r.resueltas ? ` Las ${r.resueltas} afectaciones registradas ya están resueltas.` : ''}`,
    );
    b.hechos.push(...act);
    if (r.tratamientos.length) {
      const x = r.tratamientos[0];
      const t = `El último tratamiento fue el ${fechaCorta(x.dia)} con ${insumoTxt(ent.kb, x.insumo)}${x.dosis != null ? ` (${num(x.dosis)} ${x.unidad ?? ''})`.trimEnd() : ''} para ${x.objetivo.toLowerCase()} en la planta ${x.planta}.`;
      b.partes.push(t);
      b.hechos.push(t);
    }
    if (r.ultimoSeguimiento) {
      const s = `El último seguimiento fue el ${fechaCorta(r.ultimoSeguimiento.dia)} (${r.ultimoSeguimiento.objetivo.toLowerCase()} en la planta ${r.ultimoSeguimiento.planta}, resultado ${(r.ultimoSeguimiento.resultado ?? 'sin dato').toLowerCase().replace('_', ' ')}).`;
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
  if (ent.datos?.sensores?.length) b.partes.push(...describirSensores(ent, b, ent.datos.sensores));
  if (ent.datos?.labores?.ok) {
    const del = ent.datos.labores.labores.filter((l) => !l.lote || normalizar(l.lote).includes(normalizar(lote.nombre)) || normalizar(l.lote).includes(normalizar(lote.codigo)));
    if (del.length) b.partes.push(`Tiene pendiente: ${unirLista(del.map((x) => laborTxt(x, ent.ahora)))}.`);
    citarDatos(b, 'Labores pendientes del ERP agronómico');
  }
  for (const d of ent.datos?.discrepancias ?? []) b.advertencias.push(d);
  b.limitaciones.push(...(ent.datos?.avisos ?? []).filter((a) => !b.limitaciones.includes(a)));
  cierre(ent, b, 'estado_lote');
  // Nunca ofrecer los sensores de un lote sin circuito (falla 6).
  if (ent.datos?.sensores && !ent.datos.sensores.length) b.sugerencias = b.sugerencias.filter((s) => !/condiciones ambientales|sensores/i.test(s));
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
  const enL = /^lote\b/i.test(lote.nombre) ? `En el ${lote.nombre}` : `En ${lote.nombre}`;
  const cuando = per ? ` durante ${per.nombre} (del ${fechaCorta(per.desde)} al ${fechaCorta(per.hasta)})` : '';
  // "el 15/10/2026, poda sanitaria" / "el 20/10/2026, tratamiento de antracnosis con Difenoconazol 250 EC (0.5 L)".
  const frase = (t: TareaHistorial) => {
    const f = t.fechaFinalizacion ?? t.fechaInicio;
    const que = (t.observacion ?? '').replace(/\s*·.*$/, '').trim() || t.tipo;
    const ins = t.insumos.map((i) => `${insumoTxt(ent.kb, i.nombre)}${i.cantidad != null ? ` (${num(i.cantidad)} ${i.unidad ?? ''})`.replace(' )', ')') : ''}`);
    return `el ${f ? fechaCorta(f) : 'sin fecha'}, ${que.charAt(0).toLowerCase()}${que.slice(1)}${ins.length ? ` con ${unirLista(ins)}` : ''}`;
  };
  if (h && h.origen !== 'bitacora') {
    citarDatos(b, `Historial de tareas de ${lote.nombre} (ERP agronómico, solo lectura)`);
    if (!realizadas.length) b.partes.push(`${enL} no hay actividades realizadas${cuando}.`);
    else {
      b.hechos.push(...realizadas.slice(0, 10).map((x) => lineaTarea(x, ent.kb)));
      if (realizadas.length <= 4) {
        b.partes.push(`${enL} se hicieron ${realizadas.length === 1 ? 'una actividad' : `${realizadas.length} actividades`}${cuando}: ${unirLista(realizadas.map(frase))}.`);
      } else {
        const porTipo = new Map<string, number>();
        realizadas.forEach((t) => porTipo.set(t.tipo, (porTipo.get(t.tipo) ?? 0) + 1));
        b.partes.push(`${enL} se hicieron ${realizadas.length} actividades${cuando}: ${unirLista([...porTipo].map(([k, v]) => `${v} de ${k.toLowerCase()}`))}. Las más recientes: ${unirLista(realizadas.slice(-3).map(frase))}.`);
      }
    }
  }
  const tratos = (ent.datos?.resumen?.tratamientos ?? []).filter((t) => enPeriodo(t.dia));
  citarDatos(b, `Bitácora fitosanitaria de ${lote.nombre}`);
  if (tratos.length) {
    const t = tratos.map((x) => `el ${fechaCorta(x.dia)}, ${x.objetivo.toLowerCase()} en la planta ${x.planta} con ${insumoTxt(ent.kb, x.insumo)}${x.dosis != null ? ` (${num(x.dosis)} ${x.unidad ?? ''})`.replace(' )', ')') : ''}`);
    if (tratos.length <= 3) {
      // Pocos: una oración corta por tratamiento.
      b.partes.push(tratos.map((x, i) => `${i === 0 ? `En Sanidad hay ${tratos.length === 1 ? 'un tratamiento registrado' : `${tratos.length} tratamientos registrados`}. ` : ''}El ${fechaCorta(x.dia)} se trató ${conArticulo(x.objetivo)} de la planta ${x.planta} con ${insumoTxt(ent.kb, x.insumo).replace(/^\w/, (c) => c.toLowerCase())}${x.dosis != null ? ` (${num(x.dosis)} ${x.unidad ?? ''})`.replace(' )', ')') : ''}.`).join(' '));
    } else {
      // Muchos: agrupados por producto, con el rango de fechas (el detalle queda en los hechos).
      const porInsumo = new Map<string, typeof tratos>();
      for (const x of tratos) porInsumo.set(insumoTxt(ent.kb, x.insumo), [...(porInsumo.get(insumoTxt(ent.kb, x.insumo)) ?? []), x]);
      const dias = tratos.map((x) => x.dia).sort();
      const grupos = [...porInsumo].map(([ins, xs]) => `con ${ins.replace(/^\w/, (c) => c.toLowerCase())}, ${xs.length} (${unirLista([...new Set(xs.map((x) => x.objetivo.toLowerCase()))])})`);
      b.partes.push(`En Sanidad hay ${tratos.length} tratamientos registrados${cuando}, entre el ${fechaCorta(dias[0])} y el ${fechaCorta(dias[dias.length - 1])}. ${grupos.map((g) => `${g.charAt(0).toUpperCase()}${g.slice(1)}.`).join(' ')} El último fue el ${fechaCorta(dias[dias.length - 1])}.`);
    }
    b.hechos.push(...t);
  } else b.partes.push(`No hay tratamientos registrados${cuando}.`);
  for (const d of ent.datos?.discrepancias ?? []) b.advertencias.push(d);
  b.limitaciones.push(...(ent.datos?.avisos ?? []));
  cierre(ent, b, 'historial_lote');
  return b;
}

const TEXTO_COMPARACION: Record<string, string> = {
  similar: 'es similar a lo recomendado',
  mas_corto: 'es un intervalo bastante más corto (se aplica más seguido) de lo recomendado',
  mas_largo: 'es un intervalo bastante más largo (se aplica menos seguido) de lo recomendado',
};

export function planFrecuencia(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('frecuencia_aplicaciones', { lote: ent.lote, entidad: ent.entidad });
  const lote = ent.lote!;
  const f = ent.datos?.frecuencia;
  citarDatos(b, `Historial de aplicaciones de ${lote.nombre}`);
  const sobre = f?.filtroEntidad ? ` para ${f.filtroEntidad}` : '';
  // «¿Cada cuánto se aplica el difenoconazol?»: se responde sobre ESE producto (caso K10 de la verificación contra la BD).
  const pedido = ent.kb.intervalos.productos.find((g) => [g.producto, ...(g.alias ?? [])].some((a) => coincide(ent.pregunta.normal, normalizar(a))));
  if (pedido && f) {
    const usa = (ins: string[]) => ins.some((i) => [pedido.producto, ...(pedido.alias ?? [])].some((a) => normalizar(i).includes(normalizar(a))));
    if (!f.aplicaciones.some((a) => usa(a.insumos))) {
      const enL = /^lote\b/i.test(lote.nombre) ? `En el ${lote.nombre}` : `En ${lote.nombre}`;
      b.partes.push(`${enL} no hay aplicaciones de ${pedido.producto} registradas.`);
      b.partes.push(
        pedido.intervalo_dias == null
          ? `Para el ${pedido.producto} no hay un intervalo fijo de aplicación${pedido.reinspeccion_dias != null ? `; lo que se hace es revisar el resultado unos ${pedido.reinspeccion_dias} días después de aplicar` : ''}.`
          : `Para el ${pedido.producto} se recomienda aplicar cada ${pedido.intervalo_dias} días.`,
      );
      const fr = seccionPorEtiqueta(ent, 'frecuencia de aplicacion');
      if (fr) citar(b, [fr]);
      cierre(ent, b, 'frecuencia_aplicaciones');
      return b;
    }
    f.porProducto = f.porProducto.filter((p) => p.guia?.producto === pedido.producto);
  }
  if (!f || !f.total.cantidad) {
    b.partes.push(`No existen aplicaciones fitosanitarias registradas${sobre} en ${lote.nombre}, por lo que no es posible calcular la frecuencia real.`);
  } else {
    const t = f.total;
    const lista = f.aplicaciones.map((a) => `- ${fechaCorta(a.dia)}: ${a.tipoTarea ?? 'tratamiento de la bitácora'}${a.insumos.length ? ` con ${a.insumos.map((x) => insumoTxt(ent.kb, x)).join(', ')}` : ''}${a.objetivo ? ` (para ${a.objetivo})` : ' (la tarea no especifica qué se trataba)'}.`);
    const enL = /^lote\b/i.test(lote.nombre) ? `En el ${lote.nombre}` : `En ${lote.nombre}`;
    const con = (a: (typeof f.aplicaciones)[number]) => (a.insumos.length ? a.insumos.map((x) => insumoTxt(ent.kb, x)).join(' y ') : 'un tratamiento');
    if (f.aplicaciones.length <= 3) {
      // Pocas aplicaciones: una frase con fecha, producto y para qué.
      const items = f.aplicaciones.map((a) => `el ${fechaCorta(a.dia)} con ${con(a)}${a.objetivo ? ` para ${a.objetivo.toLowerCase()}` : ''}`);
      b.partes.push(`${enL} se ${t.cantidad === 1 ? 'hizo una aplicación' : `hicieron ${t.cantidad} aplicaciones`}${sobre}: ${unirLista(items)}.`);
    } else {
      // Muchas: resumen por producto con el rango de fechas (el detalle queda en los hechos).
      const grupos = new Map<string, string[]>();
      for (const a of f.aplicaciones) grupos.set(con(a), [...(grupos.get(con(a)) ?? []), a.dia]);
      const res = [...grupos].map(([p, dias]) => `${dias.length} de ${p}${dias.length > 1 ? ` entre el ${fechaCorta(dias[0])} y el ${fechaCorta(dias[dias.length - 1])}` : ` el ${fechaCorta(dias[0])}`}`);
      const [unico] = grupos.size === 1 ? [...grupos] : [];
      b.partes.push(
        unico
          ? `${enL} se aplicó ${unico[0]} ${t.cantidad} veces${sobre}, entre el ${fechaCorta(unico[1][0])} y el ${fechaCorta(unico[1][unico[1].length - 1])}.`
          : `${enL} se hicieron ${t.cantidad} aplicaciones${sobre}: ${unirLista(res)}.`,
      );
    }
    b.hechos.push(...lista);
    if (t.intervaloMedio != null) {
      const iguales = t.intervalos.every((x) => x === t.intervalos[0]);
      const s = `${iguales ? `Se aplicó cada ${t.intervalos[0]} días` : `Entre una aplicación y otra pasaron ${unirLista(t.intervalos.map(String))} días, es decir, en promedio se aplicó cada ${num(t.intervaloMedio)} días`}. La última fue el ${fechaCorta(t.ultima!)} (${t.diasDesdeUltima === 0 ? 'hoy' : `hace ${diasTxt(t.diasDesdeUltima!)}`}).`;
      b.partes.push(s);
      b.hechos.push(s);
    } else {
      const s = `Como solo hay una aplicación (${t.diasDesdeUltima === 0 ? 'hoy' : `hace ${diasTxt(t.diasDesdeUltima!)}`}), todavía no se puede calcular cada cuánto se aplica.`;
      b.partes.push(s);
      b.hechos.push(s);
    }
    for (const p of f.porProducto) {
      if (!p.guia) {
        b.partes.push(`Para ${p.producto} no hay un intervalo de aplicación establecido, así que no hay con qué comparar.`);
        continue;
      }
      const fr = seccionPorEtiqueta(ent, 'frecuencia de aplicacion');
      if (fr && fr.fragmento.entidad === p.guia.producto) citar(b, [fr]);
      if (p.guia.intervalo_dias == null) {
        b.partes.push(`Para ${p.producto} no hay un intervalo fijo de aplicación${p.guia.reinspeccion_dias != null ? `; lo que se hace es revisar el resultado unos ${p.guia.reinspeccion_dias} días después de aplicar` : ''}.`);
        if (p.guia.reinspeccion_dias != null && p.calculo.diasDesdeUltima != null && p.calculo.diasDesdeUltima < p.guia.reinspeccion_dias) {
          b.partes.push(`La última aplicación de ${p.producto} fue ${p.calculo.diasDesdeUltima === 0 ? 'hoy' : `hace ${diasTxt(p.calculo.diasDesdeUltima)}`}, y el resultado se revisa a los ${p.guia.reinspeccion_dias} días aproximadamente, así que conviene inspeccionar antes de repetir.`);
        }
        continue;
      }
      if (p.comparacion === 'una_sola_aplicacion') {
        b.partes.push(`Para ${p.producto} se recomienda aplicar cada ${p.guia.intervalo_dias} días, pero solo hay una aplicación registrada, así que todavía no se puede comparar.`);
      } else if (TEXTO_COMPARACION[p.comparacion]) {
        b.partes.push(`Para ${p.producto} se recomienda aplicar cada ${p.guia.intervalo_dias} días, y en el lote se ha aplicado en promedio cada ${num(p.calculo.intervaloMedio)} días: ${TEXTO_COMPARACION[p.comparacion]}.`);
        if (p.comparacion !== 'similar') {
          b.partes.push(`Conviene revisar esa frecuencia con el docente responsable, que es quien la ajusta en la planificación del ERP (yo no creo ni modifico tareas).`);
        }
      }
    }
    if (f.sinObjetivo > 0) b.limitaciones.push(f.sinObjetivo === 1 ? 'Una de las aplicaciones no dice qué enfermedad o plaga se trataba, así que no puedo asociarla a un problema concreto.' : `${f.sinObjetivo} aplicaciones no dicen qué enfermedad o plaga se trataba, así que no puedo asociarlas a un problema concreto.`);
    if (f.origen === 'bitacora') b.limitaciones.push('Para este cálculo solo conté los tratamientos registrados en Sanidad, no otras tareas del ERP.');
  }
  b.partes.push('Antes de repetir una aplicación química conviene revisar las plantas y reforzar las prácticas preventivas.');
  b.limitaciones.push(...(ent.datos?.avisos ?? []).filter((a) => !b.limitaciones.includes(a)));
  for (const d of ent.datos?.discrepancias ?? []) b.advertencias.push(d);
  cierre(ent, b, 'frecuencia_aplicaciones');
  return b;
}

/** "tratamiento del perforador en el Lote 1, desde el 28/10/2026" (sin el código suelto del ERP). */
function laborTxt(x: { tipo: string; lote: string | null; fechaInicio: string | null; observacion: string | null }, ahora?: Date): string {
  const obs = (x.observacion ?? '').replace(/\s*·\s*T\d+-L\d+\s*$/i, '').trim();
  const que = obs || x.tipo;
  const lote = x.lote ? (/^lote\b/i.test(x.lote) ? ` en el ${x.lote}` : ` en ${x.lote}`) : '';
  let cuando = '';
  if (x.fechaInicio) {
    // Una labor con fecha pasada se dice atrasada (Fase 5 del pulido 2): nunca se presenta como normal.
    const atraso = ahora ? diasEntre(x.fechaInicio, ahora) : 0;
    cuando = atraso > 0
      ? `, programada para el ${fechaCorta(x.fechaInicio)}; ya está atrasada ${diasTxt(atraso)}`
      : atraso === 0 && ahora ? ', programada para hoy' : `, programada para el ${fechaCorta(x.fechaInicio)}`;
  }
  return `${que.charAt(0).toLowerCase()}${que.slice(1)}${lote}${cuando}`;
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
      const det = lista.map((x) => `${x.tipo} | ${x.lote ?? ''} | ${x.fechaInicio ? fechaCorta(x.fechaInicio) : ''} | ${ESTADOS[x.estado] ?? x.estado.toLowerCase()} | ${x.observacion ?? ''}`);
      b.partes.push(
        lista.length === 1
          ? `Tiene una labor pendiente: ${laborTxt(lista[0], ent.ahora)}.`
          : lista.length <= 2
            ? `Tiene ${lista.length} labores pendientes: ${unirLista(lista.map((x) => laborTxt(x, ent.ahora)))}.`
            : `Tiene ${lista.length} labores pendientes:\n${lista.slice(0, 6).map((x) => `- ${laborTxt(x, ent.ahora).charAt(0).toUpperCase()}${laborTxt(x, ent.ahora).slice(1)}.`).join('\n')}`,
      );
      b.hechos.push(...det);
    }
  }
  b.partes.push('Las labores las planifica el docente en el ERP; yo solo se las muestro.');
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
    const art = (n: string) => (/^lote\b/i.test(n) ? `el ${n}` : n);
    const afect = (n: number) => `${n} ${n === 1 ? 'afectación' : 'afectaciones'}`;
    b.partes.push(
      empate
        ? `Varios lotes empatan con ${afect(top.total)} cada uno.`
        : `El lote con más problemas es ${art(top.nombre)} (${top.codigo}), con ${afect(top.total)} (${top.activas} ${top.activas === 1 ? 'activa' : 'activas'}${top.masFrecuente ? `; la más frecuente es ${conArticulo(top.masFrecuente)}` : ''}).`,
    );
    const resto = (empate ? c : c.slice(1)).map((x) => `${art(x.nombre)}, ${afect(x.total)} (${x.activas} ${x.activas === 1 ? 'activa' : 'activas'})`);
    const sin = (ent.datos?.comparacion ?? []).filter((x) => x.total === 0).map((x) => art(x.nombre));
    b.partes.push(
      `${resto.length ? `Le ${resto.length === 1 ? 'sigue' : 'siguen'} ${unirLista(resto)}.` : ''}${sin.length ? ` ${unirLista(sin).replace(/^el/, 'El')} no ${sin.length === 1 ? 'tiene' : 'tienen'} registros.` : ''} No cuento los registros anulados.`.trim(),
    );
    b.hechos.push(...lineas);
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
    const top = t.filter((x) => x.veces === t[0].veces);
    const veces = (n: number) => (n === 1 ? 'una vez' : `${n} veces`);
    b.partes.push(
      top.length > 1
        ? `Desde el ${fechaCorta(desde)}, ${unirLista(top.map((x) => conArticulo(x.nombre)))} empatan como las más frecuentes: se detectaron ${veces(t[0].veces)} cada una.`
        : `Desde el ${fechaCorta(desde)}, la más frecuente fue ${conArticulo(t[0].nombre)}: se detectó ${veces(t[0].veces)}.`,
    );
    const resto = t.slice(top.length, 5).map((x) => `${conArticulo(x.nombre)} (${veces(x.veces)})`);
    if (resto.length) b.partes.push(`Después le ${resto.length === 1 ? 'sigue' : 'siguen'} ${unirLista(resto)}. No cuento los registros anulados.`);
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
  // Los códigos de planta solo si los pide ("¿cuáles?").
  const conCodigos = algunoCoincide(ent.pregunta.normal, ['cuales', 'codigo*', 'que plantas son', 'dime las plantas', 'lista de plantas']);
  const porLote = new Map<number, AfectacionInfo[]>();
  for (const a of activas) porLote.set(a.loteId, [...(porLote.get(a.loteId) ?? []), a]);
  const plantas = new Set(activas.map((a) => a.planta)).size;
  // Conteo coherente (falla 7): si una planta tiene dos registros, se dice «8 registros en 7 plantas; la … tiene dos».
  const porPlanta = new Map<string, number>();
  for (const a of activas) porPlanta.set(a.planta, (porPlanta.get(a.planta) ?? 0) + 1);
  const dobles = [...porPlanta].filter(([, k]) => k > 1);
  const lotesTxt = `${porLote.size} ${porLote.size === 1 ? 'lote' : 'lotes'}`;
  b.partes.push(
    dobles.length
      ? `Tienes ${activas.length} registros activos en ${plantas} plantas de ${lotesTxt}; ${unirLista(dobles.map(([pl, k]) => `la ${pl} tiene ${k === 2 ? 'dos' : k}`))}.`
      : `Tienes ${plantas} ${plantas === 1 ? 'planta con problemas' : 'plantas con problemas'} en ${lotesTxt}.`,
  );
  if (dobles.length) b.datosUsados.codigos_permitidos = dobles.map(([pl]) => pl);
  const ordenLotes = [...porLote.entries()].sort((x, y) => masUrgente(x[1][0], y[1][0]));
  b.partes.push(ordenLotes.slice(0, 4).map(([id, afs]) => resumenDeLote(nombreLote(id), afs, conCodigos)).join(' '));
  if (ordenLotes.length > 4) b.partes.push(`Y hay ${ordenLotes.length - 4} lotes más con registros activos.`);
  b.partes.push(loMasUrgente(activas, nombreLote));
  b.hechos.push(...activas.map((a) => `${a.nombre} | planta ${a.planta} | ${nombreLote(a.loteId)} | ${(a.severidad ?? '').toLowerCase()} | ${a.estado} | ${fechaCorta(a.fechaDeteccion)}`));
  b.registradas.push(...activas.map((a) => a.nombre));
  b.datosUsados.codigos = conCodigos;
  b.cierre = conCodigos ? null : 'Si quieres, te digo cuáles son las plantas.';
  b.sinCierre = conCodigos;
  const top = ent.lotes.find((l) => l.id === activas[0].loteId);
  b.sugerencias = [...(conCodigos ? [] : ['¿Cuáles son las plantas?']), ...(top ? [`Estado ${delLote(top.nombre)}`] : [])];
  return b;
}

const SEV: Record<string, [string, string]> = { SEVERA: ['severa', 'severas'], MODERADA: ['moderada', 'moderadas'], LEVE: ['leve', 'leves'] };
const NUM: Record<number, string> = { 1: 'una', 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco' };

/**
 * "En el Lote 1 hay 6 plantas con problemas. Dos están graves: perforador del fruto y cochinilla harinosa. También hay
 * antracnosis en 3 plantas, mancha blanca de la hoja y pudrición del pedúnculo, leves o moderadas."
 */
export function resumenDeLote(nombre: string, afs: AfectacionInfo[], conCodigos: boolean): string {
  const en = /^lote\b/i.test(nombre) ? `En el ${nombre}` : `En ${nombre}`;
  const plantas = new Set(afs.map((a) => a.planta)).size;
  const cod = (a: AfectacionInfo) => (conCodigos ? ` (${a.planta})` : '');
  const sev = (a: AfectacionInfo) => SEV[a.severidad ?? '']?.[0] ?? 'sin severidad';
  if (afs.length === 1) {
    const a = afs[0];
    return `${en} hay 1 planta con ${a.nombre.toLowerCase()}${cod(a)}, ${sev(a)}.`;
  }
  const out = [`${en} hay ${plantas} ${plantas === 1 ? 'planta' : 'plantas'} con problemas${afs.length > plantas ? ` (${afs.length} registros activos)` : ''}.`];
  const severas = afs.filter((a) => a.severidad === 'SEVERA');
  const resto = afs.filter((a) => a.severidad !== 'SEVERA');
  if (severas.length) {
    const n = severas.length;
    out.push(`${n === 1 ? 'Una está grave' : `${(NUM[n] ?? String(n)).replace(/^\w/, (c) => c.toUpperCase())} están graves`}: ${unirLista(severas.map((a) => `${a.nombre.toLowerCase()}${cod(a)}`))}.`);
  }
  if (resto.length) {
    const grupos = new Map<string, AfectacionInfo[]>();
    for (const a of resto) grupos.set(a.nombre.toLowerCase(), [...(grupos.get(a.nombre.toLowerCase()) ?? []), a]);
    const items = [...grupos].map(([n, xs]) => (conCodigos ? `${n} (${xs.map((x) => x.planta).join(', ')})` : `${n}${xs.length > 1 ? ` en ${xs.length} plantas` : ''}`));
    const sevs = [...new Set(resto.map((a) => a.severidad ?? ''))].filter((s) => SEV[s]).sort((a, c) => (a === 'LEVE' ? -1 : c === 'LEVE' ? 1 : 0));
    const cola = sevs.length === 1 ? `, ${SEV[sevs[0]][resto.length === 1 ? 0 : 1]}` : sevs.length > 1 ? `, ${sevs.map((s) => SEV[s][1]).join(' o ')}` : '';
    out.push(`${severas.length ? 'También hay' : 'Hay'} ${unirLista(items)}${cola}.`);
  }
  return out.join(' ');
}

/** Destaca TODAS las de severidad más alta, no solo una. */
export function loMasUrgente(activas: AfectacionInfo[], nombreLote: (id: number) => string): string {
  const max = activas.reduce((m, a) => Math.max(m, PESO_SEVERIDAD[a.severidad ?? ''] ?? 0), 0);
  const top = activas.filter((a) => (PESO_SEVERIDAD[a.severidad ?? ''] ?? 0) === max);
  const lote = (a: AfectacionInfo) => nombreLote(a.loteId);
  const enLote = (a: AfectacionInfo) => `${conArticulo(a.nombre)} en ${/^lote\b/i.test(lote(a)) ? `el ${lote(a)}` : lote(a)}`;
  const sinGraves = max < (PESO_SEVERIDAD.SEVERA ?? 3) ? 'No hay ninguna planta grave (severa). ' : '';
  const sev = SEV[top[0].severidad ?? ''] ?? ['sin severidad', 'sin severidad'];
  if (top.length === 1) {
    const u = top[0];
    return `${sinGraves}Lo más urgente es ${enLote(u)} (${sev[0]}): ${u.estado === 'ABIERTA' ? 'conviene revisarla primero y registrar su seguimiento' : 'ya tiene seguimiento; conviene confirmar cómo evoluciona'}.`;
  }
  const abiertas = top.filter((a) => a.estado === 'ABIERTA');
  if (top.length <= 3) {
    return `${sinGraves}Lo más urgente son las ${NUM[top.length] ?? top.length} ${sev[1]} (${unirLista([...new Set(top.map((a) => a.nombre.toLowerCase()))])}): conviene revisarlas primero${abiertas.length ? ' y registrar su seguimiento' : ' y confirmar cómo evolucionan'}.`;
  }
  // Muchas con la misma severidad: se empieza por las que siguen abiertas (sin tratamiento ni seguimiento).
  const sel = (abiertas.length ? abiertas : top).slice(0, 3);
  return `${sinGraves}Lo más urgente son las ${sev[1]}; conviene empezar por ${abiertas.length ? 'las que siguen abiertas' : 'las más antiguas'}: ${unirLista(sel.map(enLote))}.`;
}


/**
 * «¿Qué lote debo inspeccionar?»: días desde la última inspección (detección o seguimiento) de cada lote, comparados con
 * el plazo de la Alerta 3 de la base («más de 7 días desde el último monitoreo»). Sin inventar plazos.
 */
export function planInspeccion(ent: EntradaPlan): Borrador {
  const b = nuevoBorrador('inspeccion');
  const afs = ent.datos?.afectaciones ?? [];
  const s = seccionPorEtiqueta(ent, 'alerta 3');
  const dias = s ? Number(/m[aá]s de (\d+) d[ií]as/i.exec(s.texto)?.[1] ?? NaN) : NaN;
  if (s) citar(b, [s]);
  citarDatos(b, 'Bitácora fitosanitaria de todos los lotes');
  const filas = ent.lotes
    .filter((l) => l.estado === 'ACTIVO' && (!ent.lote || l.id === ent.lote.id))
    .map((l) => ({ l, r: resumirLote(l.id, afs) }))
    .map(({ l, r }) => ({ l, ultima: r.ultimaInspeccion, dias: r.ultimaInspeccion ? diasEntre(r.ultimaInspeccion, ent.ahora) : null }));
  const nombre = (l: { nombre: string }) => (/^lote\b/i.test(l.nombre) ? `el ${l.nombre}` : l.nombre);
  const pendientes = filas.filter((f) => f.dias != null && Number.isFinite(dias) && f.dias > dias).sort((a, c) => c.dias! - a.dias!);
  if (pendientes.length) {
    b.partes.push(
      `${pendientes.length === 1 ? 'Conviene inspeccionar' : 'Conviene inspeccionar primero'} ${unirLista(pendientes.map((f) => `${nombre(f.l)} (${f.dias} días sin inspección; la última fue el ${fechaCorta(f.ultima!)})`))}. Lo recomendable es hacer una nueva inspección cuando pasan más de ${dias} días desde el último monitoreo.`,
    );
  } else if (Number.isFinite(dias)) b.partes.push(`Ningún lote con registros pasa de ${dias} días sin inspección.`);
  const sin = filas.filter((f) => f.dias == null).map((f) => nombre(f.l));
  if (sin.length) b.partes.push(`${unirLista(sin).replace(/^el/, 'El')} no ${sin.length === 1 ? 'tiene' : 'tienen'} inspecciones registradas en Sanidad.`);
  b.hechos.push(...filas.map((f) => `${f.l.nombre} | última inspección ${f.ultima ? fechaCorta(f.ultima) : 'ninguna'} | ${f.dias ?? '-'} días`));
  b.sinCierre = true;
  b.sugerencias = pendientes[0] ? [`Estado ${delLote(pendientes[0].l.nombre)}`] : [];
  return b;
}
