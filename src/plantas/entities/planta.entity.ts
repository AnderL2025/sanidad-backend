import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, OneToMany } from 'typeorm';
import { Lote } from '../../lotes/entities/lote.entity';
import { Tarea } from '../../actividades/entities/tarea.entity';

export enum EstadoPlanta {
  ACTIVA = 'ACTIVA',
  EN_PRODUCCION = 'EN_PRODUCCION',
  ENFERMA = 'ENFERMA',
  INACTIVA = 'INACTIVA',
}

@Entity('plantas')
export class Planta {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'lote_id', type: 'int' })
  loteId: number;

  @Column({ name: 'codigo_planta', type: 'varchar', length: 50, unique: true })
  codigoPlanta: string;

  @Column({ name: 'fecha_siembra', type: 'date', nullable: true })
  fechaSiembra: string | null;

  @Column({
    name: 'estado_planta',
    type: 'enum',
    enum: EstadoPlanta,
    enumName: 'enum_plantas_estado',
    default: EstadoPlanta.ACTIVA,
  })
  estadoPlanta: EstadoPlanta;

  @ManyToOne(() => Lote, (lote) => lote.plantas)
  @JoinColumn({ name: 'lote_id' })
  lote: Lote;

  @OneToMany(() => Tarea, (tarea) => tarea.planta)
  tareas: Tarea[];
}