import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';

export class TurnoDto {
  @IsIn(['usuario', 'asistente'], { message: 'rol debe ser "usuario" o "asistente"' })
  rol: 'usuario' | 'asistente';

  @IsString()
  @MaxLength(4000)
  texto: string;

  /** Opcional: las sugerencias que devolvió ese turno del asistente (para resolver "2"). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  sugerencias?: string[];
}

export class PreguntaDto {
  @IsString()
  @IsNotEmpty({ message: 'mensaje no puede estar vacío' })
  @MaxLength(1000, { message: 'mensaje no puede superar 1000 caracteres' })
  mensaje: string;

  /** Últimos turnos de la conversación (el servidor no guarda conversaciones; recorta a los últimos 8). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => TurnoDto)
  historial?: TurnoDto[];

  @IsOptional()
  @IsInt()
  @Min(1)
  lote_id?: number;
}
