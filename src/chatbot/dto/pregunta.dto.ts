import { IsString, IsNotEmpty, IsOptional, IsInt } from 'class-validator';

export class PreguntaDto {
  @IsString()
  @IsNotEmpty()
  mensaje?: string;

  @IsOptional()
  @IsInt()
  loteId?: number;
}