import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, OneToMany } from 'typeorm';
import { Lote } from '../../lotes/entities/lote.entity';
import { Planta } from '../../plantas/entities/planta.entity';
import { Usuario } from '../../usuarios/entities/usuario.entity';
import { TipoTarea } from './tipo-tarea.entity';
import { Registro } from './registro.entity';

export enum EstadoTarea {
  PENDIENTE = 'PENDIENTE',
  EN_PROCESO = 'EN_PROCESO',
  FINALIZADA = 'FINALIZADA',
  CANCELADA = 'CANCELADA',
}

@Entity('tareas')
export class Tarea {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'lote_id', type: 'int' })
  loteId: number;

  @Column({ name: 'planta_id', type: 'int', nullable: true })
  plantaId: number | null;

  @Column({ name: 'usuario_id', type: 'int' })
  usuarioId: number;

  @Column({ name: 'tipo_tarea_id', type: 'int' })
  tipoTareaId: number;

  @Column({ name: 'fecha_inicio', type: 'date', nullable: true })
  fechaInicio: string | null;

  @Column({ name: 'fecha_fin', type: 'date', nullable: true })
  fechaFin: string | null;

  @Column({
    name: 'estado',
    type: 'enum',
    enum: EstadoTarea,
    enumName: 'enum_tareas_estado',
    default: EstadoTarea.PENDIENTE,
  })
  estado: EstadoTarea;

  @Column({ name: 'observacion', type: 'text', nullable: true })
  observacion: string | null;

  @ManyToOne(() => Lote, (lote) => lote.tareas)
  @JoinColumn({ name: 'lote_id' })
  lote: Lote;

  @ManyToOne(() => Planta, (planta) => planta.tareas, { nullable: true })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta | null;

  @ManyToOne(() => Usuario)
  @JoinColumn({ name: 'usuario_id' })
  usuario: Usuario;

  @ManyToOne(() => TipoTarea, (tipoTarea) => tipoTarea.tareas)
  @JoinColumn({ name: 'tipo_tarea_id' })
  tipoTarea: TipoTarea;

  @OneToMany(() => Registro, (registro) => registro.tarea)
  registros: Registro[];
}