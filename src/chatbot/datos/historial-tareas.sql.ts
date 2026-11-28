import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { HistorialTareas, TareaHistorial } from './tipos';

/**
 * ÚNICO punto donde Sanidad lee tareas del ERP directamente de la base (SOLO LECTURA, solo SELECT).
 * Se usa porque el ERP aún no tiene una ruta de tareas por lote. Pendiente de confirmar con García
 * (ver DECISIONES_CHATBOT.md D09). Cuando exista la ruta, se reemplaza esta clase y nada más.
 */
export class HistorialTareasSql {
  private readonly log = new Logger('HistorialTareas');
  constructor(private readonly ds: DataSource) {}

  async leer(loteId: number, dias: number): Promise<HistorialTareas> {
    try {
      const filas = await this.ds.query(
        `SELECT t.id, t.lote_id, tt.nombre_tarea AS tipo, tt.app_registro::text AS app_registro, t.estado::text AS estado,
                tt.consume_insumos,
                to_char(t.fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio, t.fecha_finalizacion, t.observacion
           FROM tareas t JOIN tipos_tarea tt ON tt.id = t.tipo_tarea_id
          WHERE t.lote_id = $1
            AND coalesce(t.fecha_finalizacion::date, t.fecha_inicio, CURRENT_DATE) >= CURRENT_DATE - make_interval(days => $2)
          ORDER BY coalesce(t.fecha_finalizacion::date, t.fecha_inicio) DESC NULLS LAST, t.id DESC
          LIMIT 200`,
        [loteId, dias],
      );
      const ids = filas.map((f: any) => f.id);
      const insumos = ids.length
        ? await this.ds.query(
            `SELECT ti.tarea_id, i.nombre, ti.cantidad_usada::float AS cantidad, i.unidad
               FROM tarea_insumos ti JOIN insumos i ON i.id = ti.insumo_id WHERE ti.tarea_id = ANY($1)`,
            [ids],
          )
        : [];
      const tareas: TareaHistorial[] = filas.map((f: any) => ({
        id: f.id,
        loteId: f.lote_id,
        tipo: f.tipo,
        appRegistro: f.app_registro,
        estado: f.estado,
        fechaInicio: f.fecha_inicio,
        fechaFinalizacion: f.fecha_finalizacion ? new Date(f.fecha_finalizacion).toISOString() : null,
        observacion: f.observacion,
        insumos: insumos.filter((i: any) => i.tarea_id === f.id).map((i: any) => ({ nombre: i.nombre, cantidad: i.cantidad, unidad: i.unidad })),
        consumeInsumos: f.consume_insumos === true, // DEF-21
      }));
      return { origen: 'bd_solo_lectura', tareas, aviso: null };
    } catch (e) {
      this.log.warn(`No se pudo leer el historial de tareas: ${(e as Error).message}`);
      return {
        origen: 'bitacora',
        tareas: [],
        aviso: 'No pude consultar el historial de tareas del lote, así que solo uso los tratamientos y seguimientos registrados en Sanidad.',
      };
    }
  }
}
