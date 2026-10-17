import { Entity, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { Planta } from '../../plantas/entities/planta.entity';
import { Dispositivo } from '../../sensores/entities/dispositivo.entity';
import { Tarea } from '../../actividades/entities/tarea.entity';

export enum EstadoLote {
  ACTIVO = 'ACTIVO',
  INACTIVO = 'INACTIVO',
}

@Entity('lotes')
export class Lote {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'codigo_lote', type: 'varchar', length: 50, unique: true })
  codigoLote: string;

  @Column({ name: 'nombre_lote', type: 'varchar', length: 100 })
  nombreLote: string;

  @Column({ name: 'ubicacion', type: 'varchar', length: 150, nullable: true })
  ubicacion: string | null;

  @Column({ name: 'area_hectareas', type: 'numeric', precision: 10, scale: 2, nullable: true })
  areaHectareas: number | null;

  @Column({
    name: 'estado',
    type: 'enum',
    enum: EstadoLote,
    enumName: 'enum_lotes_estado',
    default: EstadoLote.ACTIVO,
  })
  estado: EstadoLote;

  @OneToMany(() => Planta, (planta) => planta.lote)
  plantas: Planta[];

  @OneToMany(() => Dispositivo, (dispositivo) => dispositivo.lote)
  dispositivos: Dispositivo[];

  @OneToMany(() => Tarea, (tarea) => tarea.lote)
  tareas: Tarea[];
}