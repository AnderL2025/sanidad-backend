export class ContextoLoteDto {
  lote: {
    id: number;
    codigoLote: string;
    nombreLote: string;
    ubicacion: string | null;
    estado: string;
  };

  condicionesAmbientales: {
    sensorId: number;
    tipo: string | null;
    unidad: string | null;
    umbralMin: number | null;
    umbralMax: number | null;
    ultimoValor: number | null;
    fechaLectura: Date | null;
  }[];

  actividadesRecientes: {
    id: number;
    tipoTarea: string | null;
    fechaInicio: string | null;
    fechaFin: string | null;
    estado: string;
    observacion: string | null;
  }[];

  generadoEn: Date;
}