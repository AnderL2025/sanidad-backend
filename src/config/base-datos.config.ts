import { existsSync, readFileSync } from 'fs';
import type { TypeOrmModuleOptions } from '@nestjs/typeorm';

/** Lee una variable ya validada (ConfigService) o cruda (process.env): los booleanos pueden llegar como texto. */
type Leer = (clave: string) => string | number | boolean | undefined;

const esVerdad = (v: unknown, porDefecto: boolean) => (v == null || String(v).trim() === '' ? porDefecto : String(v).trim().toLowerCase() === 'true');

/**
 * DEPLOY-01: SSL activable desde el entorno para la base en la nube (DigitalOcean la exige).
 * - DB_SSL=false (por defecto): sin SSL, como siempre en local.
 * - DB_SSL=true + DB_SSL_CA=<ruta>: cifra y comprueba que el servidor es quien dice ser, con ese certificado.
 * - DB_SSL=true sin DB_SSL_CA: cifra y comprueba con las autoridades del sistema.
 * - DB_SSL_VERIFICAR=false: cifra pero NO comprueba la identidad del servidor. Apaño para empezar, no para quedarse.
 */
function opcionesSsl(get: Leer): false | { rejectUnauthorized: boolean; ca?: string } {
  if (!esVerdad(get('DB_SSL'), false)) return false;
  const verificar = esVerdad(get('DB_SSL_VERIFICAR'), true);
  const ruta = String(get('DB_SSL_CA') ?? '').trim();
  if (!ruta) return { rejectUnauthorized: verificar };
  if (!existsSync(ruta)) throw new Error(`DB_SSL_CA: no se encontró el certificado en ${ruta}`);
  return { rejectUnauthorized: verificar, ca: readFileSync(ruta, 'utf8') };
}

/** Opciones de TypeORM a partir del entorno. Se separó de app.module.ts para probarla sin base de datos. */
export function opcionesBaseDeDatos(get: Leer): TypeOrmModuleOptions {
  const num = (k: string, d: number) => {
    const v = get(k);
    return v == null || String(v).trim() === '' ? d : Number(v);
  };
  return {
    type: 'postgres',
    host: get('DB_HOST') as string,
    port: num('DB_PORT', 5432),
    username: get('DB_USERNAME') as string,
    password: get('DB_PASSWORD') as string,
    database: get('DB_NAME') as string,
    ssl: opcionesSsl(get),
    autoLoadEntities: true,
    synchronize: false,
    // Pool dimensionado y sin fugas (Fase 6 del chatbot): conexiones ociosas se cierran; no se espera eternamente.
    // En producción el grupo reparte ~22 conexiones: a Sanidad le tocan 2 (DB_POOL_MAX=2).
    extra: {
      max: num('DB_POOL_MAX', 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      // Ninguna consulta puede quedarse colgada con una conexión del pool (la más pesada de hoy tarda < 5 ms).
      statement_timeout: num('DB_STATEMENT_TIMEOUT_MS', 15_000),
    },
  };
}
