import { TipoFito } from '../catalogo/entities/fito.entities';

/**
 * PENDIENTE DE COORDINACIÓN CON EL EQUIPO: estos nombres deben existir en tipos_tarea.
 * tipos_tarea es una tabla compartida entre los módulos: no insertar en la BD real
 * sin avisar antes al equipo (ver db/sprint2_tipos_tarea.sql).
 */
export const TIPO_TAREA_INSPECCION_ENFERMEDAD = 'Inspección de enfermedad';
export const TIPO_TAREA_INSPECCION_PLAGA = 'Inspección de plaga';

export type TipoAfectacion = Extract<TipoFito, 'ENFERMEDAD' | 'PLAGA'>;

/** Lo único que cambia entre una afectación por enfermedad y una por plaga. */
export interface ConfigAfectacion {
  tipoTarea: string;
  etiqueta: string; // para mensajes
  claveId: 'enfermedadId' | 'plagaId'; // nombre del campo en la respuesta
  claveNombre: 'enfermedad' | 'plaga';
}

export const CONFIG_AFECTACION: Record<TipoAfectacion, ConfigAfectacion> = {
  ENFERMEDAD: { tipoTarea: TIPO_TAREA_INSPECCION_ENFERMEDAD, etiqueta: 'enfermedad', claveId: 'enfermedadId', claveNombre: 'enfermedad' },
  PLAGA: { tipoTarea: TIPO_TAREA_INSPECCION_PLAGA, etiqueta: 'plaga', claveId: 'plagaId', claveNombre: 'plaga' },
};
