import { diaLocal } from './fechas';
import { AfectacionInfo, LoteInfo } from './tipos';

/** Resúmenes de la bitácora fitosanitaria. Funciones puras. */

export interface TratamientoResumen {
  dia: string;
  insumo: string | null;
  dosis: number | null;
  unidad: string | null;
  objetivo: string;
  planta: string;
  tareaId: number | null;
}

export interface ResumenLote {
  loteId: number;
  total: number;
  activas: AfectacionInfo[];
  resueltas: number;
  anuladas: number;
  enfermedadesActivas: number;
  plagasActivas: number;
  tratamientos: TratamientoResumen[]; // más reciente primero
  ultimoSeguimiento: { dia: string; resultado: string | null; objetivo: string; planta: string } | null;
  ultimaInspeccion: string | null; // último día con detección o seguimiento
  reincidencias: { nombre: string; tipo: string; veces: number }[];
}

export function resumirLote(loteId: number, afs: AfectacionInfo[]): ResumenLote {
  const delLote = afs.filter((a) => a.loteId === loteId);
  const vigentes = delLote.filter((a) => a.estado !== 'ANULADA');
  const activas = vigentes.filter((a) => a.estado === 'ABIERTA' || a.estado === 'EN_SEGUIMIENTO');
  const tratamientos: TratamientoResumen[] = [];
  let ultimoSeg: ResumenLote['ultimoSeguimiento'] = null;
  let ultimaInsp: string | null = null;
  for (const a of vigentes) {
    // La detección misma es una inspección (en la bitácora es la fila raíz y puede no venir en la lista de eventos).
    const det = diaLocal(a.fechaDeteccion);
    if (!ultimaInsp || det > ultimaInsp) ultimaInsp = det;
    for (const e of a.eventos) {
      if (e.estado === 'ANULADO') continue;
      const dia = diaLocal(e.fecha);
      if (e.tipo === 'TRATAMIENTO') tratamientos.push({ dia, insumo: e.insumo, dosis: e.dosis, unidad: e.dosisUnidad, objetivo: a.nombre, planta: a.planta, tareaId: e.tareaId });
      if (e.tipo === 'SEGUIMIENTO' && (!ultimoSeg || dia > ultimoSeg.dia)) ultimoSeg = { dia, resultado: e.resultado, objetivo: a.nombre, planta: a.planta };
      if ((e.tipo === 'SEGUIMIENTO' || e.tipo === 'DETECCION') && (!ultimaInsp || dia > ultimaInsp)) ultimaInsp = dia;
    }
  }
  const conteo = new Map<string, { nombre: string; tipo: string; veces: number }>();
  for (const a of vigentes) {
    const c = conteo.get(a.nombre) ?? { nombre: a.nombre, tipo: a.tipo, veces: 0 };
    c.veces++;
    conteo.set(a.nombre, c);
  }
  return {
    loteId,
    total: vigentes.length,
    activas,
    resueltas: vigentes.filter((a) => a.estado === 'RESUELTA').length,
    anuladas: delLote.length - vigentes.length,
    enfermedadesActivas: activas.filter((a) => a.tipo === 'ENFERMEDAD').length,
    plagasActivas: activas.filter((a) => a.tipo === 'PLAGA').length,
    tratamientos: tratamientos.sort((a, b) => b.dia.localeCompare(a.dia)),
    ultimoSeguimiento: ultimoSeg,
    ultimaInspeccion: ultimaInsp,
    reincidencias: [...conteo.values()].filter((c) => c.veces > 1).sort((a, b) => b.veces - a.veces),
  };
}

export interface FilaComparacion {
  loteId: number;
  codigo: string;
  nombre: string;
  total: number;
  activas: number;
  enfermedades: number;
  plagas: number;
  tratamientos: number;
  masFrecuente: string | null;
}

/** Lotes ordenados por cantidad de afectaciones registradas (sin anuladas). Los lotes sin registros también aparecen. */
export function compararLotes(afs: AfectacionInfo[], lotes: LoteInfo[]): FilaComparacion[] {
  return lotes
    .filter((l) => l.estado === 'ACTIVO')
    .map((l) => {
      const r = resumirLote(l.id, afs);
      const vig = afs.filter((a) => a.loteId === l.id && a.estado !== 'ANULADA');
      const porNombre = new Map<string, number>();
      vig.forEach((a) => porNombre.set(a.nombre, (porNombre.get(a.nombre) ?? 0) + 1));
      const top = [...porNombre.entries()].sort((a, b) => b[1] - a[1])[0];
      return {
        loteId: l.id,
        codigo: l.codigo,
        nombre: l.nombre,
        total: r.total,
        activas: r.activas.length,
        enfermedades: vig.filter((a) => a.tipo === 'ENFERMEDAD').length,
        plagas: vig.filter((a) => a.tipo === 'PLAGA').length,
        tratamientos: r.tratamientos.length,
        masFrecuente: top ? top[0] : null,
      };
    })
    .sort((a, b) => b.total - a.total || b.activas - a.activas || a.loteId - b.loteId);
}

export interface FilaTendencia {
  nombre: string;
  tipo: string;
  veces: number;
  lotes: number[];
  ultima: string;
}

/** Cuántas veces se detectó cada enfermedad o plaga desde `desde` (YYYY-MM-DD). */
export function tendencias(afs: AfectacionInfo[], desde: string, tipo?: string): FilaTendencia[] {
  const m = new Map<string, FilaTendencia>();
  for (const a of afs) {
    if (a.estado === 'ANULADA' || (tipo && a.tipo !== tipo)) continue;
    const dia = diaLocal(a.fechaDeteccion);
    if (dia < desde) continue;
    const f = m.get(a.nombre) ?? { nombre: a.nombre, tipo: a.tipo, veces: 0, lotes: [], ultima: dia };
    f.veces++;
    if (!f.lotes.includes(a.loteId)) f.lotes.push(a.loteId);
    if (dia > f.ultima) f.ultima = dia;
    m.set(a.nombre, f);
  }
  return [...m.values()].sort((a, b) => b.veces - a.veces || a.nombre.localeCompare(b.nombre));
}
