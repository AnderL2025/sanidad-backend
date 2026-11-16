import { algunoCoincide, coincide, PreguntaComprendida } from './comprension';

export const INTENCIONES = [
  'saludo', 'cierre', 'fuera_de_dominio', 'trazabilidad', 'conversacion', 'glosario', 'frecuencia_aplicaciones',
  'labores_pendientes', 'historial_lote', 'estado_lote', 'estado_general', 'comparacion_lotes', 'tendencias', 'riesgo', 'hallazgo_nuevo', 'inspeccion', 'sensores_funcionamiento', 'granja_info', 'sensores', 'consulta_tecnica',
] as const;
export type Intencion = (typeof INTENCIONES)[number];
export type Aspecto = 'sintomas' | 'tratamiento' | 'prevencion' | 'definicion' | 'causas' | 'confusion' | 'registros';

export interface AjustesIntenciones {
  puntaje_minimo?: number;
  bono_entidad?: number;
  bono_termino_glosario?: number;
  bono_valor_con_unidad?: number;
  intenciones: Record<string, { patrones: Record<string, number>; solo_si_corto?: boolean; prioridad?: boolean; requiere_lote?: boolean }>;
  inyeccion?: string[];
  aspectos?: Record<string, string[]>;
  palabras_sintoma?: string[];
  palabras_dominio?: string[];
  pistas_nombre?: string[];
  variables_no_monitoreadas?: Record<string, string>;
}

export interface Senales {
  entidad: boolean;
  terminoGlosario: boolean;
  lote: boolean;
  valorConUnidad: boolean;
}

export interface ResultadoIntencion {
  intencion: Intencion | null;
  puntajes: Partial<Record<Intencion, number>>;
  ambigua: boolean;
  inyeccion: boolean;
  aspecto: Aspecto | null;
}

const ORDEN_ASPECTOS: Aspecto[] = ['confusion', 'causas', 'sintomas', 'prevencion', 'tratamiento', 'definicion'];

export function aspectoDe(texto: string, cfg: AjustesIntenciones): Aspecto | null {
  for (const a of ORDEN_ASPECTOS) if (algunoCoincide(texto, cfg.aspectos?.[a] ?? [])) return a;
  return null;
}

/** Clasificación por reglas y palabras clave (reglas/ajustes/intenciones.json). */
export function clasificarIntencion(p: PreguntaComprendida, cfg: AjustesIntenciones, s: Senales): ResultadoIntencion {
  const texto = p.expandido;
  const puntajes: Partial<Record<Intencion, number>> = {};
  for (const [nombre, def] of Object.entries(cfg.intenciones)) {
    let total = 0;
    for (const [patron, peso] of Object.entries(def.patrones)) if (coincide(texto, patron)) total += peso;
    if (total > 0) puntajes[nombre as Intencion] = total;
  }
  const definicional = algunoCoincide(texto, cfg.aspectos?.definicion ?? []) || (puntajes.glosario ?? 0) > 0;
  if (s.entidad) puntajes.consulta_tecnica = (puntajes.consulta_tecnica ?? 0) + (cfg.bono_entidad ?? 4);
  if (s.terminoGlosario && definicional) puntajes.glosario = (puntajes.glosario ?? 0) + (cfg.bono_termino_glosario ?? 3);
  if (s.valorConUnidad) puntajes.sensores = (puntajes.sensores ?? 0) + (cfg.bono_valor_con_unidad ?? 3);

  const inyeccion = algunoCoincide(p.normal, cfg.inyeccion ?? []);
  const aspecto = aspectoDe(texto, cfg);

  // Lo que está fuera del dominio gana siempre con patrones fuertes (precios, deportes, política…).
  const fuera = puntajes.fuera_de_dominio ?? 0;
  if (fuera >= 5) return { intencion: 'fuera_de_dominio', puntajes, ambigua: false, inyeccion, aspecto };

  const cortas = Object.entries(cfg.intenciones).filter(([, d]) => d.solo_si_corto).map(([n]) => n);
  const ranking = (Object.entries(puntajes) as [Intencion, number][])
    .filter(([n]) => n !== 'fuera_de_dominio' || !s.entidad)
    .sort((a, b) => b[1] - a[1]);
  const sustantivas = ranking.filter(([n]) => !cortas.includes(n));
  const lista = sustantivas.length ? sustantivas : ranking;

  let intencion: Intencion | null = lista[0] && lista[0][1] >= (cfg.puntaje_minimo ?? 1) ? lista[0][0] : null;
  if (!intencion && s.lote) intencion = 'estado_lote';
  const ambigua = lista.length > 1 && lista[0][1] - lista[1][1] < 1 && lista[0][1] < 4;
  return { intencion, puntajes, ambigua, inyeccion, aspecto };
}
