import { IsInt, IsOptional, IsDateString, IsString, IsEnum } from 'class-validator';
import { EstadoTarea } from '../entities/tarea.entity';

export class CreateTareaDto {
  @IsInt()
  loteId?: number;

  @IsOptional()
  @IsInt()
  plantaId?: number;

  @IsInt()
  usuarioId?: number;

  @IsInt()
  tipoTareaId?: number;

  @IsOptional()
  @IsDateString()
  fechaInicio?: string;

  @IsOptional()
  @IsDateString()
  fechaFin?: string;

  @IsOptional()
  @IsEnum(EstadoTarea)
  estado?: EstadoTarea;

  @IsOptional()
  @IsString()
  observacion?: string;
}