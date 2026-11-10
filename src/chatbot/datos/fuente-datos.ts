import { AfectacionInfo, HistorialTareas, LaborPendiente, LoteInfo, SensorLecturas } from './tipos';

/**
 * Puerto de datos operativos del chatbot. Todo es de SOLO LECTURA.
 * Implementaciones: Postgres (producción) y memoria (pruebas y evaluación).
 */
export interface FuenteDatos {
  lotes(): Promise<LoteInfo[]>;
  /** Afectaciones con su línea de tiempo. Sin lote = todas (para comparar lotes y tendencias). */
  afectaciones(loteId?: number): Promise<AfectacionInfo[]>;
  /** Historial de tareas del lote de los últimos `dias` días (datos del ERP). */
  historialTareas(loteId: number, dias: number): Promise<HistorialTareas>;
  /** Sensores del lote (lote → dispositivo → sensor) con sus lecturas de los últimos `dias` días con datos. */
  sensores(loteId: number | undefined, dias: number): Promise<SensorLecturas[]>;
  /** Nombres de productos registrados en el sistema (insumos y tratamientos del catálogo). */
  productosRegistrados(): Promise<string[]>;
}

/** Labores pendientes del usuario en el ERP (GET /agronomia/mis-tareas con su token). */
export interface FuenteLabores {
  pendientes(authHeader: string | undefined): Promise<{ ok: boolean; labores: LaborPendiente[]; aviso: string | null }>;
}

export const FUENTE_DATOS = Symbol('FUENTE_DATOS');
export const FUENTE_LABORES = Symbol('FUENTE_LABORES');
