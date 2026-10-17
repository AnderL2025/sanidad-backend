import { IsArray, IsIn, IsInt, IsOptional, IsString, Length } from 'class-validator';

/** Sirve para enfermedad, plaga y tratamiento. En creación solo nombreComun es obligatorio (se valida en el service). */
export class FichaDto {
  @IsOptional() @IsString() @Length(1, 100) codigo?: string;
  @IsOptional() @IsString() @Length(1, 200) nombreComun?: string;
  @IsOptional() @IsString() @Length(0, 255) nombreCientifico?: string;
  @IsOptional() @IsString() @Length(0, 255) clasificacion?: string;
  @IsOptional() @IsString() @Length(0, 50) nivelImportancia?: string;
  @IsOptional() @IsString() descripcion?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) sintomas?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) organosAfectados?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) condicionesFavorables?: string[];
  // Solo tratamientos
  @IsOptional() @IsString() @Length(0, 200) ingredienteActivo?: string;
  @IsOptional() @IsString() @Length(0, 200) dosis?: string;
  @IsOptional() @IsString() modoUso?: string;
  @IsOptional() @IsInt() productoId?: number;
  @IsOptional() @IsArray() @IsInt({ each: true }) relacionados?: number[];
  @IsOptional() @IsString() imagenUrl?: string;
  @IsOptional() @IsIn(['ACTIVO', 'INACTIVO']) estado?: 'ACTIVO' | 'INACTIVO';
}
