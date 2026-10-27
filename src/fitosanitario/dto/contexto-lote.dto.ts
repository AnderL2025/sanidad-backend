export class ContextoLoteDto {
  lote: { id: number; codigoLote: string; nombreLote: string; estado: string };

  /** Afectaciones del lote (vista v_fito_afectaciones_estado) con su línea de tiempo. */
  afectaciones: {
    id: number;
    planta: string;
    tipo: string;
    nombre: string;
    severidad: string;
    estado: string;
    fechaDeteccion: Date;
    tratamientos: number;
    ultimoResultado: string | null;
  }[];

  generadoEn: Date;
}
