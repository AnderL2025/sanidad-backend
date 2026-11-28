import { normalizar } from '../conocimiento/texto';
import { diaLocal, diasEntre } from './fechas';
import { AfectacionInfo, TareaHistorial } from './tipos';

/**
 * Frecuencia real de aplicaciones en un lote. Funciones puras: calculan fechas e intervalos;
 * la comparación con la guía la redacta el modelo a partir de estos números.
 */

export interface Aplicacion {
  dia: string; // YYYY-MM-DD (hora de Ecuador)
  origen: 'tarea' | 'bitacora';
  tareaId: number | null;
  tipoTarea: string | null;
  insumos: string[];
  observacion: string | null;
  /** Enfermedad o plaga tratada, si el registro lo dice. null = la tarea no especifica qué se trataba. */
  objetivo: string | null;
}

export interface Frecuencia {
  cantidad: number;
  dias: string[];
  intervalos: number[];
  intervaloMedio: number | null;
  intervaloMin: number | null;
  intervaloMax: number | null;
  ultima: string | null;
  diasDesdeUltima: number | null;
}

export type Comparacion = 'similar' | 'mas_corto' | 'mas_largo' | 'sin_intervalo_en_guia' | 'sin_historial' | 'una_sola_aplicacion';

/** Une tareas finalizadas de aplicación (ERP) y tratamientos de la bitácora, sin contar dos veces la misma tarea. */
export function aplicacionesDelLote(
  tareas: TareaHistorial[],
  afectaciones: AfectacionInfo[],
  tiposAplicacion: string[],
  identificar: (texto: string) => string | null,
): Aplicacion[] {
  const tipos = new Set(tiposAplicacion.map(normalizar));
  const objetivoPorTarea = new Map<number, string>();
  const sueltas = new Map<string, Aplicacion>();
  for (const a of afectaciones) {
    if (a.estado === 'ANULADA') continue;
    for (const e of a.eventos) {
      if (e.tipo !== 'TRATAMIENTO' || e.estado === 'ANULADO') continue;
      if (e.tareaId != null) {
        if (!objetivoPorTarea.has(e.tareaId)) objetivoPorTarea.set(e.tareaId, a.nombre);
        continue;
      }
      const dia = diaLocal(e.fecha);
      const clave = `${dia}|${e.insumo ?? ''}|${a.nombre}`;
      if (!sueltas.has(clave)) {
        sueltas.set(clave, { dia, origen: 'bitacora', tareaId: null, tipoTarea: null, insumos: e.insumo ? [e.insumo] : [], observacion: e.observacion, objetivo: a.nombre });
      }
    }
  }
  const deTareas: Aplicacion[] = tareas
    // DEF-21: las de Producción por su nombre (configurable en frecuencias.json); las de Sanidad por su tipo: gastan insumo.
    .filter((t) => t.estado === 'FINALIZADA' && (tipos.has(normalizar(t.tipo)) || (t.appRegistro === 'SANIDAD' && t.consumeInsumos === true)))
    .map((t) => ({
      dia: diaLocal(t.fechaFinalizacion ?? t.fechaInicio!),
      origen: 'tarea' as const,
      tareaId: t.id,
      tipoTarea: t.tipo,
      insumos: t.insumos.map((i) => i.nombre),
      observacion: t.observacion,
      objetivo: objetivoPorTarea.get(t.id) ?? (t.observacion ? identificar(t.observacion) : null),
    }))
    .filter((a) => !!a.dia);
  // Tratamientos de la bitácora con tarea que el historial no trajo (p. ej. si solo hay bitácora).
  const idsTareas = new Set(deTareas.map((a) => a.tareaId));
  const conTareaSinHistorial: Aplicacion[] = [];
  for (const a of afectaciones) {
    if (a.estado === 'ANULADA') continue;
    for (const e of a.eventos) {
      if (e.tipo !== 'TRATAMIENTO' || e.estado === 'ANULADO' || e.tareaId == null || idsTareas.has(e.tareaId)) continue;
      idsTareas.add(e.tareaId);
      conTareaSinHistorial.push({ dia: diaLocal(e.fecha), origen: 'bitacora', tareaId: e.tareaId, tipoTarea: null, insumos: e.insumo ? [e.insumo] : [], observacion: e.observacion, objetivo: a.nombre });
    }
  }
  return [...deTareas, ...conTareaSinHistorial, ...sueltas.values()].sort((a, b) => a.dia.localeCompare(b.dia));
}

/** Fechas, intervalos entre días distintos de aplicación e intervalo medio. */
export function calcularFrecuencia(aps: Aplicacion[], hoy: Date): Frecuencia {
  const dias = [...new Set(aps.map((a) => a.dia))].sort();
  const intervalos = dias.slice(1).map((d, i) => diasEntre(dias[i], d));
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return {
    cantidad: aps.length,
    dias,
    intervalos,
    intervaloMedio: intervalos.length ? r1(intervalos.reduce((s, x) => s + x, 0) / intervalos.length) : null,
    intervaloMin: intervalos.length ? Math.min(...intervalos) : null,
    intervaloMax: intervalos.length ? Math.max(...intervalos) : null,
    ultima: dias.length ? dias[dias.length - 1] : null,
    diasDesdeUltima: dias.length ? diasEntre(dias[dias.length - 1], hoy) : null,
  };
}

/** Clasifica el intervalo real frente al de la guía (si la guía lo trae). Tolerancia relativa, p. ej. 0.25 = ±25 %. */
export function compararConGuia(f: Frecuencia, guiaDias: number | null, tolerancia = 0.25): Comparacion {
  if (!f.cantidad) return 'sin_historial';
  if (guiaDias == null) return 'sin_intervalo_en_guia';
  if (f.intervaloMedio == null) return 'una_sola_aplicacion';
  const r = f.intervaloMedio / guiaDias;
  if (r < 1 - tolerancia) return 'mas_corto';
  if (r > 1 + tolerancia) return 'mas_largo';
  return 'similar';
}
