import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, OneToMany } from 'typeorm';
import { Lote } from '../../lotes/entities/lote.entity';
import { Usuario } from '../../usuarios/entities/usuario.entity';
import { Sensor } from './sensor.entity';

@Entity('dispositivos')
export class Dispositivo {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'usuario_id', type: 'int' })
  usuarioId: number;

  @Column({ name: 'lote_id', type: 'int' })
  loteId: number;

  @Column({ name: 'nombre', type: 'varchar', length: 100, nullable: true })
  nombre: string | null;

  @Column({ name: 'mac_address', type: 'varchar', length: 17, nullable: true, unique: true })
  macAddress: string | null;

  @Column({ name: 'activo', type: 'boolean', default: true })
  activo: boolean;

  @ManyToOne(() => Lote, (lote) => lote.dispositivos)
  @JoinColumn({ name: 'lote_id' })
  lote: Lote;

  @ManyToOne(() => Usuario)
  @JoinColumn({ name: 'usuario_id' })
  usuario: Usuario;

  @OneToMany(() => Sensor, (sensor) => sensor.dispositivo)
  sensores: Sensor[];
}