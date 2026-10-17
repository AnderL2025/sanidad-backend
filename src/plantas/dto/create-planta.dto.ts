import { IsInt, IsString, IsOptional, IsDateString, IsEnum, Length } from 'class-validator';
import { EstadoPlanta } from '../entities/planta.entity';

export class CreatePlantaDto {
  @IsInt()
  loteId?: number;

  @IsString()
  @Length(1, 50)
  codigoPlanta?: string;

  @IsOptional()
  @IsDateString()
  fechaSiembra?: string;

  @IsOptional()
  @IsEnum(EstadoPlanta)
  estadoPlanta?: EstadoPlanta;
}