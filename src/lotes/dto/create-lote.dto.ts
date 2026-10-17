import { IsString, IsOptional, IsNumber, IsEnum, Length, Min } from 'class-validator';
import { EstadoLote } from '../entities/lote.entity';

export class CreateLoteDto {
  @IsString()
  @Length(1, 50)
  codigoLote?: string;

  @IsString()
  @Length(1, 100)
  nombreLote?: string;

  @IsOptional()
  @IsString()
  @Length(0, 150)
  ubicacion?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  areaHectareas?: number;

  @IsOptional()
  @IsEnum(EstadoLote)
  estado?: EstadoLote;
}