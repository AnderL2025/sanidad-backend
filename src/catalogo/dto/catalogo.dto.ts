import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Length, MaxLength, Min } from 'class-validator';

/** Sirve para enfermedad, plaga y tratamiento. En creación solo nombreComun es obligatorio (se valida en el service). */
export class FichaDto {
  @IsOptional() @IsString() @Length(1, 100) codigo?: string;
  @IsOptional() @IsString() @Length(1, 200) nombreComun?: string;
  @IsOptional() @IsString() @Length(0, 255) nombreCientifico?: string;
  @IsOptional() @IsString() @Length(0, 255) clasificacion?: string;
  @IsOptional() @IsString() @Length(0, 50) nivelImportancia?: string;
  @IsOptional() @IsString() @MaxLength(4000) descripcion?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(500, { each: true }) sintomas?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(500, { each: true }) organosAfectados?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(500, { each: true }) condicionesFavorables?: string[];
  // Solo tratamientos
  @IsOptional() @IsString() @Length(0, 200) ingredienteActivo?: string;
  @IsOptional() @IsString() @Length(0, 200) dosis?: string;
  @IsOptional() @IsString() @MaxLength(4000) modoUso?: string;
  @IsOptional() @IsInt() @Min(1) productoId?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsInt({ each: true }) relacionados?: number[];
  @IsOptional() @IsString() imagenUrl?: string;
  @IsOptional() @IsIn(['ACTIVO', 'INACTIVO']) estado?: 'ACTIVO' | 'INACTIVO';
}
