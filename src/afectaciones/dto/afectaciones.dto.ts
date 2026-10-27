import { Type } from 'class-transformer';
import {
  IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Length, MaxLength, Max, Min,
} from 'class-validator';

export const SEVERIDADES = ['LEVE', 'MODERADA', 'SEVERA'] as const;
export const RESULTADOS = ['MEJORO', 'SIN_CAMBIOS', 'EMPEORO', 'CONTROLADA', 'DESCARTADA'] as const;

class EventoBase {
  /** Cuándo ocurrió en campo (ISO 8601). La manda la app, también si el registro se hizo sin conexión. */
  @IsDateString() fecha: string;
  @IsOptional() @IsString() @MaxLength(2000) observacion?: string;
  /** uuid generado por la app: si se reintenta el mismo envío no se duplica. */
  @IsOptional() @IsUUID() id_cliente?: string;
}

export class CrearDeteccionDto extends EventoBase {
  /** Tarea «Inspeccion Fitosanitaria» del ERP; omitir si el hallazgo fue fuera de una tarea. */
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) tarea_id?: number;
  @Type(() => Number) @IsInt() @Min(1) planta_id: number;
  @Type(() => Number) @IsInt() @Min(1) catalogo_id: number;
  @IsIn(SEVERIDADES as unknown as string[]) severidad: (typeof SEVERIDADES)[number];
}

export class CrearTratamientoDto extends EventoBase {
  @Type(() => Number) @IsInt() @Min(1) tarea_id: number;
  @Type(() => Number) @IsInt() @Min(1) insumo_id: number;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() @Max(99999999) dosis: number;
  @IsString() @Length(1, 20) dosis_unidad: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) catalogo_id?: number;
}

export class CrearSeguimientoDto extends EventoBase {
  @Type(() => Number) @IsInt() @Min(1) tarea_id: number;
  @IsIn(RESULTADOS as unknown as string[]) resultado: (typeof RESULTADOS)[number];
  @IsOptional() @IsIn(SEVERIDADES as unknown as string[]) severidad?: (typeof SEVERIDADES)[number];
}

export class CambiarEstadoDto {
  @IsIn(['VALIDADO', 'ANULADO']) estado: 'VALIDADO' | 'ANULADO';
  @IsOptional() @IsString() @MaxLength(500) motivo?: string;
}
