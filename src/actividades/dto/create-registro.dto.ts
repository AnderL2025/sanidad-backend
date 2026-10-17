import { IsInt, IsOptional, IsNumber, IsString, IsDateString } from 'class-validator';

export class CreateRegistroDto {
  @IsInt()
  tareaId?: number;

  @IsOptional()
  @IsInt()
  entero1?: number;

  @IsOptional()
  @IsInt()
  entero2?: number;

  @IsOptional()
  @IsInt()
  entero3?: number;

  @IsOptional()
  @IsNumber()
  decimal1?: number;

  @IsOptional()
  @IsNumber()
  decimal2?: number;

  @IsOptional()
  @IsString()
  texto1?: string;

  @IsOptional()
  @IsString()
  texto2?: string;

  @IsOptional()
  @IsString()
  descripcion?: string;

  @IsOptional()
  @IsDateString()
  fecha1?: string;

  @IsOptional()
  @IsDateString()
  fecha2?: string;
}