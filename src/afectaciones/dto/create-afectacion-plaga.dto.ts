import { IsInt, IsNotEmpty, IsOptional, IsString, Length, Matches, Min } from 'class-validator';

export class CreateAfectacionPlagaDto {
  @IsInt() @Min(1) loteId: number;
  @IsInt() @Min(1) plantaId: number;

  // Código de la plaga en el catálogo (ej. "cochinilla-harinosa").
  @IsString() @IsNotEmpty() @Length(1, 100) plagaId: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'fechaDeteccion debe tener formato YYYY-MM-DD' })
  fechaDeteccion: string;

  @IsString() @IsNotEmpty() @Length(3, 1000) observacion: string;

  // Se ignora: el controlador lo reemplaza por el id del token.
  @IsOptional() @IsInt() @Min(1) usuarioId?: number;
}
