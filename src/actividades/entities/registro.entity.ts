import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { Tarea } from './tarea.entity';

export enum EstadoRegistro {
  REGISTRADO = 'REGISTRADO',
  VALIDADO = 'VALIDADO',
  ANULADO = 'ANULADO',
}

@Entity('registros')
export class Registro {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'tarea_id', type: 'int' })
  tareaId: number;

  @Column({ name: 'entero_1', type: 'int', nullable: true })
  entero1: number | null;

  @Column({ name: 'entero_2', type: 'int', nullable: true })
  entero2: number | null;

  @Column({ name: 'entero_3', type: 'int', nullable: true })
  entero3: number | null;

  @Column({ name: 'decimal_1', type: 'numeric', precision: 10, scale: 2, nullable: true })
  decimal1: number | null;

  @Column({ name: 'decimal_2', type: 'numeric', precision: 10, scale: 2, nullable: true })
  decimal2: number | null;

  @Column({ name: 'texto_1', type: 'varchar', length: 255, nullable: true })
  texto1: string | null;

  @Column({ name: 'texto_2', type: 'varchar', length: 255, nullable: true })
  texto2: string | null;

  @Column({ name: 'descripcion', type: 'text', nullable: true })
  descripcion: string | null;

  @Column({ name: 'fecha_1', type: 'date', nullable: true })
  fecha1: string | null;

  @Column({ name: 'fecha_2', type: 'date', nullable: true })
  fecha2: string | null;

  @Column({
    name: 'estado',
    type: 'enum',
    enum: EstadoRegistro,
    enumName: 'enum_registros_estado',
    default: EstadoRegistro.REGISTRADO,
  })
  estado: EstadoRegistro;

  @ManyToOne(() => Tarea, (tarea) => tarea.registros)
  @JoinColumn({ name: 'tarea_id' })
  tarea: Tarea;
}