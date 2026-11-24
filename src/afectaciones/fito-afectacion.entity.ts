import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type TipoEvento = 'DETECCION' | 'TRATAMIENTO' | 'SEGUIMIENTO';
export type Severidad = 'LEVE' | 'MODERADA' | 'SEVERA';
export type Resultado = 'MEJORO' | 'SIN_CAMBIOS' | 'EMPEORO' | 'CONTROLADA' | 'DESCARTADA';
export type EstadoEvento = 'REGISTRADO' | 'VALIDADO' | 'ANULADO';

/** Bitácora de Sanidad (contrato con el ERP). Una fila = un evento; las DETECCION son las "afectaciones". */
@Entity('fito_afectaciones')
export class FitoAfectacion {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'tipo_evento', type: 'varchar', length: 12 }) tipoEvento: TipoEvento;
  @Column({ name: 'afectacion_id', type: 'int', nullable: true }) afectacionId: number | null;
  @Column({ name: 'planta_id', type: 'int' }) plantaId: number;
  @Column({ name: 'lote_id', type: 'int' }) loteId: number;
  @Column({ name: 'catalogo_id', type: 'int', nullable: true }) catalogoId: number | null;
  @Column({ type: 'varchar', length: 10, nullable: true }) severidad: Severidad | null;
  @Column({ type: 'timestamptz' }) fecha: Date;
  @Column({ name: 'tarea_id', type: 'int', nullable: true }) tareaId: number | null;
  @Column({ name: 'insumo_id', type: 'int', nullable: true }) insumoId: number | null;
  @Column({ type: 'numeric', precision: 10, scale: 2, nullable: true }) dosis: string | null;
  @Column({ name: 'dosis_unidad', type: 'varchar', length: 20, nullable: true }) dosisUnidad: string | null;
  @Column({ type: 'varchar', length: 12, nullable: true }) resultado: Resultado | null;
  @Column({ type: 'text', nullable: true }) observacion: string | null;
  @Column({ name: 'registrado_por', type: 'int' }) registradoPor: number;
  @Column({ type: 'varchar', length: 10, default: 'REGISTRADO' }) estado: EstadoEvento;
  @Column({ name: 'creado_en', type: 'timestamptz', default: () => 'now()' }) creadoEn: Date;
  /** Columna propia de Sanidad (no es del contrato): evita duplicados al reintentar/sincronizar sin conexión. */
  @Column({ name: 'id_cliente', type: 'uuid', nullable: true }) idCliente: string | null;
  /** uuid del evento (v13, recomendado por el contrato de fotos): lo genera la app; si no llega, lo pone la base. */
  @Column({ type: 'uuid', default: () => 'gen_random_uuid()' }) uuid: string;
}
