import { FuenteDatos, FuenteLabores } from './fuente-datos';
import { AfectacionInfo, HistorialTareas, LaborPendiente, LoteInfo, SensorLecturas, TareaHistorial } from './tipos';

export interface DatosMemoria {
  lotes: LoteInfo[];
  afectaciones: AfectacionInfo[];
  tareas: TareaHistorial[];
  sensores: SensorLecturas[];
  productos: string[];
  /** Simula que la lectura de tareas falla (se usa solo la bitácora). */
  historialFalla?: boolean;
  labores?: { ok: boolean; labores: LaborPendiente[] };
}

/** Fuente de datos en memoria para pruebas y evaluación (no toca ninguna base). */
export class FuenteDatosMemoria implements FuenteDatos, FuenteLabores {
  constructor(private readonly d: DatosMemoria) {}

  async lotes() {
    return this.d.lotes;
  }

  async afectaciones(loteId?: number) {
    return loteId ? this.d.afectaciones.filter((a) => a.loteId === loteId) : this.d.afectaciones;
  }

  async historialTareas(loteId: number): Promise<HistorialTareas> {
    if (this.d.historialFalla) {
      return { origen: 'bitacora', tareas: [], aviso: 'No se pudo consultar el historial de tareas del lote; se usan solo los tratamientos y seguimientos de la bitácora fitosanitaria.' };
    }
    return { origen: 'bd_solo_lectura', tareas: this.d.tareas.filter((t) => t.loteId === loteId), aviso: null };
  }

  async sensores(loteId: number | undefined) {
    return this.d.sensores.filter((s) => loteId == null || s.loteId === loteId);
  }

  async productosRegistrados() {
    return this.d.productos;
  }

  async pendientes() {
    const l = this.d.labores ?? { ok: false, labores: [] };
    return { ...l, aviso: l.ok ? null : 'No se pudo consultar las labores pendientes en el ERP agronómico; la respuesta no las incluye.' };
  }
}
