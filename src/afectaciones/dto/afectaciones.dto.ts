import {
  IsIn, IsInt, IsISO8601, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Length, MaxLength, Max, Min,
} from 'class-validator';
import { ENTERO_MAX, TextoObligatorio, TextoOpcional } from '../../common/validacion';

export const SEVERIDADES = ['LEVE', 'MODERADA', 'SEVERA'] as const;
export const RESULTADOS = ['MEJORO', 'SIN_CAMBIOS', 'EMPEORO', 'CONTROLADA', 'DESCARTADA'] as const;
/** Igual que el campo de la app (`maxLength: 1000` en los tres formularios). */
export const OBSERVACION_MAX = 1000;

// Los números del cuerpo NO se convierten desde texto ni desde true/false: la app los manda como números JSON.
//
// ORDEN: class-validator ejecuta las reglas en el orden en que se registran, y un decorador se registra de ABAJO hacia
// ARRIBA. Con stopAtFirstError solo se ve la primera que falla, así que la regla más básica («es obligatorio», «debe
// ser un número») va pegada al campo y las de rango encima. Dentro de aplicar(...) el orden es el de la lista.
const Id = (campo: string, obligatorio = true) => [
  ...(obligatorio ? [IsNotEmpty({ message: `Falta ${campo.charAt(0).toLowerCase()}${campo.slice(1)}` })] : []),
  IsInt({ message: `${campo} debe ser un número entero` }),
  Min(1, { message: `${campo} debe ser un número entero mayor que 0` }),
  Max(ENTERO_MAX, { message: `${campo} no existe` }),
];
const aplicar = (...ds: PropertyDecorator[]): PropertyDecorator => (t, k) => ds.forEach((d) => d(t, k));

class EventoBase {
  /** Cuándo ocurrió en campo (ISO 8601). La manda la app, también si el registro se hizo sin conexión. */
  @IsISO8601({ strict: true, strictSeparator: true }, { message: 'La fecha debe ser una fecha real en formato ISO 8601 (p. ej. 2026-11-23T10:00:00-05:00)' })
  @IsNotEmpty({ message: 'La fecha es obligatoria' })
  fecha: string;

  @IsOptional()
  @TextoOpcional()
  @MaxLength(OBSERVACION_MAX, { message: `La observación admite hasta ${OBSERVACION_MAX} caracteres` })
  @IsString({ message: 'La observación debe ser texto' })
  observacion?: string;

  /** uuid generado por la app: si se reintenta el mismo envío no se duplica. */
  @IsOptional() @IsUUID('all', { message: 'El identificador del envío (id_cliente) debe ser un UUID' }) id_cliente?: string;

  /** uuid del evento (v13). Lo genera la app al registrar; si llega junto a id_cliente deben ser iguales. */
  @IsOptional() @IsUUID('all', { message: 'El uuid del evento debe ser un UUID' }) uuid?: string;
}

export class CrearDeteccionDto extends EventoBase {
  /** Tarea «Inspección fitosanitaria» del ERP; omitir si el hallazgo fue fuera de una tarea. */
  @IsOptional() @aplicar(...Id('La labor (tarea_id)', false)) tarea_id?: number;
  @aplicar(...Id('La planta (planta_id)')) planta_id: number;
  @aplicar(...Id('La enfermedad o plaga (catalogo_id)')) catalogo_id: number;
  @IsIn(SEVERIDADES as unknown as string[], { message: 'La severidad debe ser LEVE, MODERADA o SEVERA' })
  severidad: (typeof SEVERIDADES)[number];
}

export class CrearTratamientoDto extends EventoBase {
  @aplicar(...Id('La labor (tarea_id)')) tarea_id: number;
  @aplicar(...Id('El insumo (insumo_id)')) insumo_id: number;

  @Max(99999999, { message: 'La dosis debe ser como máximo 99 999 999' })
  @IsPositive({ message: 'La dosis debe ser mayor que 0' })
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: 'La dosis debe ser un número con 2 decimales como máximo' })
  @IsNotEmpty({ message: 'La dosis es obligatoria' })
  dosis: number;

  @TextoObligatorio()
  @Length(1, 20, { message: 'La unidad de la dosis es obligatoria (hasta 20 caracteres)' })
  @IsString({ message: 'La unidad de la dosis es obligatoria y debe ser texto' })
  dosis_unidad: string;

  @IsOptional() @aplicar(...Id('La ficha del tratamiento (catalogo_id)', false)) catalogo_id?: number;
}

export class CrearSeguimientoDto extends EventoBase {
  @aplicar(...Id('La labor (tarea_id)')) tarea_id: number;
  @IsIn(RESULTADOS as unknown as string[], { message: 'El resultado debe ser MEJORO, SIN_CAMBIOS, EMPEORO, CONTROLADA o DESCARTADA' })
  resultado: (typeof RESULTADOS)[number];
  @IsOptional() @IsIn(SEVERIDADES as unknown as string[], { message: 'La severidad debe ser LEVE, MODERADA o SEVERA' })
  severidad?: (typeof SEVERIDADES)[number];
}

export class CambiarEstadoDto {
  @IsIn(['VALIDADO', 'ANULADO'], { message: 'El estado debe ser VALIDADO o ANULADO' }) estado: 'VALIDADO' | 'ANULADO';
  @IsOptional()
  @TextoOpcional()
  @MaxLength(500, { message: 'El motivo admite hasta 500 caracteres' })
  @IsString({ message: 'El motivo debe ser texto' })
  motivo?: string;
}
