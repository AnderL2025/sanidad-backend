/** Datos operativos que el backend entrega al chatbot (nunca los consulta el modelo por su cuenta). */

export interface LoteInfo {
  id: number;
  codigo: string;
  nombre: string;
  estado: string;
  /** Plantas registradas en el lote (tabla plantas); undefined si la fuente no lo informa. */
  plantas?: number;
}

export interface EventoBitacora {
  id: number;
  tipo: 'DETECCION' | 'TRATAMIENTO' | 'SEGUIMIENTO';
  fecha: string; // ISO
  severidad: string | null;
  resultado: string | null;
  insumo: string | null;
  dosis: number | null;
  dosisUnidad: string | null;
  tareaId: number | null;
  observacion: string | null;
  estado: string; // REGISTRADO | VALIDADO | ANULADO
}

/** Una afectación = una DETECCION con su línea de tiempo (estado calculado por v_fito_afectaciones_estado). */
export interface AfectacionInfo {
  id: number;
  loteId: number;
  planta: string;
  tipo: 'ENFERMEDAD' | 'PLAGA' | string;
  nombre: string;
  nombreCientifico: string | null;
  severidadInicial: string | null;
  severidad: string | null;
  estado: 'ABIERTA' | 'EN_SEGUIMIENTO' | 'RESUELTA' | 'ANULADA' | string;
  estadoRegistro: string;
  fechaDeteccion: string;
  ultimoResultado: string | null;
  eventos: EventoBitacora[];
}

export interface InsumoUsado {
  nombre: string;
  cantidad: number | null;
  unidad: string | null;
}

/** Tarea del ERP (solo lectura). */
export interface TareaHistorial {
  id: number;
  loteId: number;
  tipo: string;
  appRegistro: string;
  estado: string; // PENDIENTE | EN_PROCESO | FINALIZADA | CANCELADA
  fechaInicio: string | null; // YYYY-MM-DD
  fechaFinalizacion: string | null; // ISO
  observacion: string | null;
  insumos: InsumoUsado[];
  /** DEF-21: `tipos_tarea.consume_insumos`. Una labor SANIDAD que gasta insumo es un tratamiento, se llame como se llame. */
  consumeInsumos?: boolean;
}

export type OrigenTareas = 'erp' | 'bd_solo_lectura' | 'bitacora';

export interface HistorialTareas {
  origen: OrigenTareas;
  tareas: TareaHistorial[];
  aviso: string | null;
}

export interface Lectura {
  valor: number;
  fecha: string; // hora local de Ecuador, "YYYY-MM-DDTHH:mm:ss" (sin zona) o ISO con zona
}

export interface SensorLecturas {
  sensorId: number;
  loteId: number;
  dispositivo: string | null;
  tipo: string; // TEMPERATURA | HUMEDAD | PH | LUMINOSIDAD
  unidad: string | null;
  umbralMin: number | null;
  umbralMax: number | null;
  lecturas: Lectura[]; // ordenadas por fecha ascendente
  /** Todas las lecturas del sensor en la base (no solo las de la ventana de análisis). */
  totalLecturas?: number;
  /** Fecha de la primera lectura del sensor en la base (hora local de Ecuador). */
  primeraLectura?: string | null;
}

export interface LaborPendiente {
  id: number;
  tipo: string;
  lote: string | null;
  estado: string;
  /** Plantas registradas en el lote (tabla plantas); undefined si la fuente no lo informa. */
  plantas?: number;
  fechaInicio: string | null;
  observacion: string | null;
}
