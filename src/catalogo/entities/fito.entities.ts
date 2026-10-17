import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

export type TipoFito = 'ENFERMEDAD' | 'PLAGA' | 'TRATAMIENTO';
export type EstadoFito = 'ACTIVO' | 'INACTIVO';

@Entity('fito_catalogo')
export class FitoCatalogo {
  @PrimaryGeneratedColumn() id: number;
  @Column({ type: 'varchar', length: 12 }) tipo: TipoFito;
  @Column({ type: 'varchar', length: 100 }) codigo: string;
  @Column({ name: 'nombre_comun', type: 'varchar', length: 200 }) nombreComun: string;
  @Column({ name: 'nombre_cientifico', type: 'varchar', length: 255, nullable: true }) nombreCientifico: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true }) clasificacion: string | null;
  @Column({ name: 'nivel_importancia', type: 'varchar', length: 50, nullable: true }) nivelImportancia: string | null;
  @Column({ type: 'text', nullable: true }) descripcion: string | null;
  @Column({ type: 'text', array: true, default: () => "'{}'" }) sintomas: string[];
  @Column({ name: 'organos_afectados', type: 'text', array: true, default: () => "'{}'" }) organosAfectados: string[];
  @Column({ name: 'condiciones_favorables', type: 'text', array: true, default: () => "'{}'" }) condicionesFavorables: string[];
  @Column({ name: 'ingrediente_activo', type: 'varchar', length: 200, nullable: true }) ingredienteActivo: string | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) dosis: string | null;
  @Column({ name: 'modo_uso', type: 'text', nullable: true }) modoUso: string | null;
  @Column({ name: 'producto_id', type: 'int', nullable: true }) productoId: number | null;
  @Column({ type: 'int', array: true, default: () => "'{}'" }) relacionados: number[];
  @Column({ name: 'imagen_url', type: 'text', nullable: true }) imagenUrl: string | null;
  @Column({ type: 'varchar', length: 10, default: 'ACTIVO' }) estado: EstadoFito;
}
