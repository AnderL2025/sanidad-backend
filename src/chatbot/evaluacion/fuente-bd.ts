import { join } from 'path';
import { DataSource } from 'typeorm';
import { AfectacionesService } from '../../afectaciones/afectaciones.service';
import { FuenteDatos, FuenteLabores } from '../datos/fuente-datos';
import { FuenteDatosPostgres } from '../datos/fuente-datos.postgres';
import { LaborPendiente } from '../datos/tipos';

/**
 * Conexión de SOLO LECTURA a la base real para la verificación contra la BD (scripts/verificar-chatbot-contra-bd.js).
 * Lee el .env sin imprimir nada; la sesión se abre con `default_transaction_read_only = on`, así que cualquier
 * escritura fallaría en la propia base. No se usa en el servidor.
 */
export async function abrirBdSoloLectura(raiz: string): Promise<DataSource> {
  try {
    require('dotenv').config({ path: join(raiz, '.env'), quiet: true });
  } catch {
    /* sin .env: se usa process.env */
  }
  const e = process.env;
  if (!e.DB_HOST || !e.DB_NAME) throw new Error('Faltan DB_HOST/DB_NAME en el .env (no se muestran sus valores).');
  const ds = new DataSource({
    type: 'postgres',
    host: e.DB_HOST,
    port: Number(e.DB_PORT ?? 5432),
    username: e.DB_USERNAME,
    password: e.DB_PASSWORD,
    database: e.DB_NAME,
    extra: { options: '-c default_transaction_read_only=on' },
    synchronize: false,
    logging: false,
  });
  await ds.initialize();
  return ds;
}

/** Fuente de datos real (la misma clase que usa el servidor). */
export function fuenteReal(ds: DataSource): FuenteDatos {
  return new FuenteDatosPostgres(ds, new AfectacionesService(ds, null as never));
}

/**
 * Labores pendientes leídas de la base (solo para la verificación, porque el ERP real no está en esta PC):
 * tareas de tipo SANIDAD pendientes o en proceso del usuario indicado. Mismo formato que GET /agronomia/mis-tareas.
 */
export function laboresDeLaBd(ds: DataSource, usuarioId: number | null): FuenteLabores {
  return {
    async pendientes() {
      const filas = await ds.query(
        `SELECT t.id, tt.nombre_tarea AS tipo, l.nombre_lote AS lote, t.estado::text AS estado,
                to_char(t.fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio, t.observacion
           FROM tareas t JOIN tipos_tarea tt ON tt.id = t.tipo_tarea_id JOIN lotes l ON l.id = t.lote_id
          WHERE tt.app_registro::text = 'SANIDAD' AND t.estado::text IN ('PENDIENTE', 'EN_PROCESO')
            AND ($1::int IS NULL OR t.usuario_id = $1)
          ORDER BY t.fecha_inicio, t.id`,
        [usuarioId],
      );
      const labores: LaborPendiente[] = filas.map((f: any) => ({ id: f.id, tipo: f.tipo, lote: f.lote, estado: f.estado, fechaInicio: f.fecha_inicio, observacion: f.observacion }));
      return { ok: true, labores, aviso: null };
    },
  };
}
