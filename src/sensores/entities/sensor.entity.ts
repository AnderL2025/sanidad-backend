import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, OneToMany } from 'typeorm';
import { Dispositivo } from './dispositivo.entity';
import { Lectura } from './lectura.entity';

export enum TipoSensor {
  TEMPERATURA = 'TEMPERATURA',
  HUMEDAD = 'HUMEDAD',
  PH = 'PH',
  LUMINOSIDAD = 'LUMINOSIDAD',
}

@Entity('sensores')
export class Sensor {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'dispositivo_id', type: 'int' })
  dispositivoId: number;

  @Column({
    name: 'tipo',
    type: 'enum',
    enum: TipoSensor,
    enumName: 'enum_sensores_tipo',
  })
  tipo: TipoSensor;

  @Column({ name: 'unidad', type: 'varchar', length: 20, nullable: true })
  unidad: string | null;

  @Column({ name: 'umbral_min', type: 'numeric', precision: 10, scale: 2, nullable: true })
  umbralMin: number | null;

  @Column({ name: 'umbral_max', type: 'numeric', precision: 10, scale: 2, nullable: true })
  umbralMax: number | null;

  @ManyToOne(() => Dispositivo, (dispositivo) => dispositivo.sensores)
  @JoinColumn({ name: 'dispositivo_id' })
  dispositivo: Dispositivo;

  @OneToMany(() => Lectura, (lectura) => lectura.sensor)
  lecturas: Lectura[];
}