import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { Tarea } from '../../actividades/entities/tarea.entity';

export enum EstadoProducto {
  ACTIVO = 'ACTIVO',
  INACTIVO = 'INACTIVO',
}

/**
 * IMPORTANTE: esta entidad representa productos COMERCIALES derivados
 * (ej. pulpa de guanábana), NO productos fitosanitarios (fungicidas,
 * insecticidas). Los productos fitosanitarios viven únicamente en la
 * Base de Conocimientos (04_PRODUCTOS.md) y se consultan vía RAG, no
 * vía esta tabla. Ver PROBLEMA DETECTADO en la auditoría de consistencia.
 */
@Entity('productos')
export class Producto {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'tarea_origen_id', type: 'int', nullable: true })
  tareaOrigenId: number | null;

  @Column({ name: 'nombre_producto', type: 'varchar', length: 100 })
  nombreProducto: string;

  @Column({ name: 'descripcion', type: 'text', nullable: true })
  descripcion: string | null;

  @Column({ name: 'stock_actual', type: 'int', default: 0 })
  stockActual: number;

  @Column({ name: 'precio_unitario', type: 'numeric', precision: 10, scale: 2, nullable: true })
  precioUnitario: number | null;

  @Column({
    name: 'estado',
    type: 'enum',
    enum: EstadoProducto,
    enumName: 'enum_productos_estado',
    default: EstadoProducto.ACTIVO,
  })
  estado: EstadoProducto;

  @ManyToOne(() => Tarea, { nullable: true })
  @JoinColumn({ name: 'tarea_origen_id' })
  tareaOrigen: Tarea | null;
}