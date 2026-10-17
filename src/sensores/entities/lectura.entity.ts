import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { Sensor } from './sensor.entity';

@Entity('lecturas')
export class Lectura {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'sensor_id', type: 'int' })
  sensorId: number;

  @Column({ name: 'valor', type: 'numeric', precision: 10, scale: 2 })
  valor: number;

  @Column({ name: 'fecha_registro', type: 'timestamp', default: () => 'CURRENT_TIMESTAMP' })
  fechaRegistro: Date;

  @ManyToOne(() => Sensor, (sensor) => sensor.lecturas)
  @JoinColumn({ name: 'sensor_id' })
  sensor: Sensor;
}