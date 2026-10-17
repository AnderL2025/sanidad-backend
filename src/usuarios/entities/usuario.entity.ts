import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { Exclude } from 'class-transformer';
import { Rol } from './rol.entity';

@Entity('usuarios')
export class Usuario {
  @PrimaryGeneratedColumn()
  id?: number;

  @Column({ name: 'rol_id', type: 'int' })
  rolId?: number;

  @Column({ name: 'cedula', type: 'varchar', length: 10, nullable: true, unique: true })
  cedula?: string | null;

  @Column({ name: 'nombres', type: 'varchar', length: 100 })
  nombres?: string;

  @Column({ name: 'apellidos', type: 'varchar', length: 100 })
  apellidos?: string;

  @Column({ name: 'telefono', type: 'varchar', length: 20, nullable: true })
  telefono?: string | null;

  @Column({ name: 'correo', type: 'varchar', length: 150, unique: true })
  correo?: string;

  // Nunca debe salir en una respuesta JSON. Este módulo es de solo lectura
  // y no gestiona autenticación (la tabla usuarios pertenece al sistema integral).
  @Exclude()
  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash?: string;

  @Column({ name: 'activo', type: 'boolean', default: true })
  activo?: boolean;

  @ManyToOne(() => Rol, (rol) => rol.usuarios)
  @JoinColumn({ name: 'rol_id' })
  rol?: Rol;
}