import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { Tarea } from './tarea.entity';

export enum EstadoTipoTarea {
  ACTIVO = 'ACTIVO',
  INACTIVO = 'INACTIVO',
}

@Entity('tipos_tarea')
export class TipoTarea {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'nombre_tarea', type: 'varchar', length: 100, unique: true })
  nombreTarea: string;

  @Column({ name: 'descripcion', type: 'text', nullable: true })
  descripcion: string | null;

  @Column({
    name: 'estado',
    type: 'enum',
    enum: EstadoTipoTarea,
    enumName: 'enum_tipos_tarea_estado',
    default: EstadoTipoTarea.ACTIVO,
  })
  estado: EstadoTipoTarea;

  @OneToMany(() => Tarea, (tarea) => tarea.tipoTarea)
  tareas: Tarea[];
}