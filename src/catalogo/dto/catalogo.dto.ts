import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, IsUrl, Length, Max, MaxLength, Min } from 'class-validator';
import { ENTERO_MAX } from '../../common/validacion';

/** Mínimo del nombre común, igual que el formulario de la app (`catalogo_form_screen.dart › _campo`). */
export const NOMBRE_MIN = 3;

const lista = (campo: string) => [
  IsOptional(),
  IsArray({ message: `${campo} debe ser una lista de textos` }),
  ArrayMaxSize(60, { message: `${campo} admite hasta 60 elementos` }),
  IsString({ each: true, message: `Cada elemento de ${campo} debe ser texto` }),
  MaxLength(500, { each: true, message: `Cada elemento de ${campo} admite hasta 500 caracteres` }),
];
const aplicar = (...ds: PropertyDecorator[]): PropertyDecorator => (t, k) => ds.forEach((d) => d(t, k));
const texto = (campo: string, max: number) => [
  IsOptional(),
  IsString({ message: `${campo} debe ser texto` }),
  MaxLength(max, { message: `${campo} admite hasta ${max} caracteres` }),
];

/**
 * Sirve para enfermedad, plaga y tratamiento. En creación solo nombreComun es obligatorio (se valida en el service,
 * después de quitar espacios e invisibles, igual que la app). Los largos son los de la tabla fito_catalogo.
 */
export class FichaDto {
  // Orden de las reglas: ver la nota de afectaciones.dto.ts (la de abajo/derecha se ejecuta primero).
  @IsOptional() @Length(1, 100, { message: 'El código admite de 1 a 100 caracteres' }) @IsString({ message: 'El código debe ser texto' }) codigo?: string;
  @IsOptional() @Length(1, 200, { message: 'El nombre común admite hasta 200 caracteres' }) @IsString({ message: 'El nombre común debe ser texto' }) nombreComun?: string;
  @aplicar(...texto('El nombre científico', 255)) nombreCientifico?: string;
  @aplicar(...texto('La clasificación', 255)) clasificacion?: string;
  @aplicar(...texto('El nivel de importancia', 50)) nivelImportancia?: string;
  @aplicar(...texto('La descripción', 4000)) descripcion?: string;
  @aplicar(...lista('Los síntomas')) sintomas?: string[];
  @aplicar(...lista('Los órganos afectados')) organosAfectados?: string[];
  @aplicar(...lista('Las condiciones favorables')) condicionesFavorables?: string[];
  // Solo tratamientos
  @aplicar(...texto('El ingrediente activo', 200)) ingredienteActivo?: string;
  @aplicar(...texto('La dosis', 200)) dosis?: string;
  @aplicar(...texto('El modo de uso', 4000)) modoUso?: string;
  @IsOptional()
  @Max(ENTERO_MAX, { message: 'El insumo no existe' })
  @Min(1, { message: 'El insumo (insumoId) debe ser mayor que 0' })
  @IsInt({ message: 'El insumo (insumoId) debe ser un número entero' })
  insumoId?: number;
  @IsOptional()
  @Max(ENTERO_MAX, { each: true, message: 'relacionados incluye un identificador que no existe' })
  @Min(1, { each: true, message: 'Cada elemento de relacionados debe ser mayor que 0' })
  @IsInt({ each: true, message: 'Cada elemento de relacionados debe ser un número entero' })
  @ArrayMaxSize(100, { message: 'relacionados admite hasta 100 elementos' })
  @IsArray({ message: 'relacionados debe ser una lista de identificadores' })
  relacionados?: number[];
  /** La app guarda las fotos solo en el teléfono; si alguien la envía por API debe ser una dirección http(s). */
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'La imagen debe ser una dirección http(s) válida' })
  @MaxLength(2000, { message: 'La dirección de la imagen admite hasta 2000 caracteres' })
  @IsString({ message: 'La imagen debe ser una dirección http(s) válida' })
  imagenUrl?: string;
  @IsOptional() @IsIn(['ACTIVO', 'INACTIVO'], { message: 'El estado debe ser ACTIVO o INACTIVO' }) estado?: 'ACTIVO' | 'INACTIVO';
}
