import { Instantanea } from '../conocimiento/base-conocimiento';
import { resumirLote } from '../datos/analisis';
import { diaLocal, diasEntre, fechaCorta } from '../datos/fechas';
import { FuenteDatos, FuenteLabores } from '../datos/fuente-datos';
import { analizarSensor } from '../datos/sensores';
import { LoteInfo } from '../datos/tipos';
import { seccionPorEtiqueta } from './kb-consultas';
import { delLote } from './plan-comun';

/**
 * Señales de solo lectura para la portada de Anona (Fases 3 y 5 del consolidado): labores atrasadas, plantas graves sin
 * seguimiento reciente, sensores fuera del rango configurado o desactualizados y días sin inspección por lote.
 * Los plazos salen de las alertas de la base de conocimientos (Alerta 3: «más de 7 días desde el último monitoreo»);
 * no se inventan umbrales. Sin modelo, rápido, y con caché corta por lote.
 */

export interface Aviso {
  tipo: 'labor_atrasada' | 'severa_sin_seguimiento' | 'sensor_fuera_de_rango' | 'sensor_desactualizado' | 'sin_inspeccion';
  texto: string; // frase corta para mostrar
  pregunta: string; // lo que se le pregunta a Anona al tocarlo
  lote_id: number | null;
  prioridad: number; // 1 = más urgente
}

export interface Sugerencia {
  texto: string; // máximo ~28 caracteres
  pregunta: string;
}

/** Días de la Alerta 3 (sin inspección), leídos de la base; null si la alerta no está. */
export function diasAlertaInspeccion(kb: Instantanea): number | null {
  const s = seccionPorEtiqueta(kb, 'alerta 3');
  const m = s ? /m[aá]s de (\d+) d[ií]as/i.exec(s.texto) : null;
  return m ? Number(m[1]) : null;
}

const nombre = (l: LoteInfo | undefined, id: number) => (l ? (/^lote\b/i.test(l.nombre) ? `el ${l.nombre}` : l.nombre) : `el lote ${id}`);
const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export async function calcularAvisos(kb: Instantanea, datos: FuenteDatos, labores: FuenteLabores, loteId: number | null, auth: string | undefined, ahora: Date): Promise<Aviso[]> {
  const [lotes, afs, sens, lab] = await Promise.all([datos.lotes(), datos.afectaciones(loteId ?? undefined), datos.sensores(loteId ?? undefined, kb.rangos.dias_analisis ?? 7), labores.pendientes(auth)]);
  const lote = (id: number) => lotes.find((l) => l.id === id);
  const out: Aviso[] = [];
  const hoy = diaLocal(ahora);
  // 1. Labores atrasadas (fecha anterior a hoy).
  if (lab.ok) {
    for (const x of lab.labores) {
      if (!x.fechaInicio || x.fechaInicio >= hoy) continue;
      const l = lotes.find((y) => x.lote && (y.nombre === x.lote || y.codigo === x.lote));
      if (loteId && l && l.id !== loteId) continue;
      const d = diasEntre(x.fechaInicio, ahora);
      const que = (x.observacion ?? x.tipo).replace(/\s*·.*$/, '');
      out.push({ tipo: 'labor_atrasada', texto: `${may(que)}: atrasada ${d} ${d === 1 ? 'día' : 'días'}`, pregunta: '¿Qué labores tengo pendientes?', lote_id: l?.id ?? null, prioridad: 1 });
    }
  }
  // 2. Plantas severas sin seguimiento reciente (plazo de la Alerta 3).
  const dias = diasAlertaInspeccion(kb);
  if (dias != null) {
    for (const a of afs.filter((x) => (x.estado === 'ABIERTA' || x.estado === 'EN_SEGUIMIENTO') && x.severidad === 'SEVERA')) {
      const ultimo = a.eventos.filter((e) => e.estado !== 'ANULADO').map((e) => diaLocal(e.fecha)).sort().pop() ?? diaLocal(a.fechaDeteccion);
      const d = diasEntre(ultimo, ahora);
      if (d > dias) out.push({ tipo: 'severa_sin_seguimiento', texto: `${may(a.nombre.toLowerCase())} severa sin seguimiento hace ${d} días`, pregunta: '¿Qué plantas están graves?', lote_id: a.loteId, prioridad: 2 });
    }
  }
  // 3. Sensores fuera del rango configurado (solo lecturas recientes) o desactualizados (una frase por lote).
  const analisis = sens.map((s) => analizarSensor(s, kb.rangos, ahora));
  for (const id of [...new Set(analisis.map((a) => a.loteId))]) {
    const del = analisis.filter((a) => a.loteId === id && a.ultima);
    const fuera = del.filter((a) => a.vigente && a.posicionConfigurado && a.posicionConfigurado !== 'dentro');
    for (const a of fuera) out.push({ tipo: 'sensor_fuera_de_rango', texto: `${may(a.nombre)} fuera de rango en ${nombre(lote(id), id)}`, pregunta: `¿Cómo están los sensores ${delLote(lote(id)?.nombre ?? '')}?`, lote_id: id, prioridad: 2 });
    const viejas = del.filter((a) => !a.vigente);
    if (viejas.length) {
      const u = viejas.map((a) => a.ultima!.fecha).sort().pop()!;
      out.push({ tipo: 'sensor_desactualizado', texto: `Sensores ${delLote(lote(id)?.nombre ?? '')}: última lectura ${fechaCorta(u)}`, pregunta: '¿Por qué no hay datos de hoy?', lote_id: id, prioridad: 3 });
    }
  }
  // 4. Días sin inspección por lote con registros (Alerta 3).
  if (dias != null) {
    for (const id of [...new Set(afs.map((a) => a.loteId))]) {
      const r = resumirLote(id, afs);
      if (!r.ultimaInspeccion || !r.activas.length) continue;
      const d = diasEntre(r.ultimaInspeccion, ahora);
      if (d > dias) out.push({ tipo: 'sin_inspeccion', texto: `${may(nombre(lote(id), id))}: ${d} días sin inspección`, pregunta: '¿Qué lote debo inspeccionar?', lote_id: id, prioridad: 3 });
    }
  }
  return out.sort((a, b) => a.prioridad - b.prioridad);
}

/** Hasta 4 sugerencias de inicio, ordenadas por lo que de verdad pasa en la granja (etiquetas cortas). */
export function sugerenciasDesdeAvisos(avisos: Aviso[], loteId: number | null): Sugerencia[] {
  const out: Sugerencia[] = [];
  const add = (texto: string, pregunta = texto) => {
    if (out.length < 4 && !out.some((x) => x.texto === texto)) out.push({ texto, pregunta });
  };
  const hay = (t: Aviso['tipo']) => avisos.some((a) => a.tipo === t);
  if (hay('labor_atrasada')) add('¿Qué labores tengo hoy?', '¿Qué labores tengo pendientes?');
  if (hay('severa_sin_seguimiento')) add('¿Qué plantas están graves?');
  if (hay('sensor_fuera_de_rango') || hay('sensor_desactualizado')) add(loteId ? '¿Cómo están los sensores?' : '¿Cómo están los sensores?');
  if (hay('sin_inspeccion')) add('¿Qué lote debo inspeccionar?');
  add('Mi planta está mal');
  add('¿Qué es la antracnosis?');
  add('¿Qué plantas tengo enfermas?');
  return out;
}
