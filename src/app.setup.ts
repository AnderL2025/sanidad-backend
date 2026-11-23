import { ClassSerializerInterceptor, INestApplication, LogLevel } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import helmet from 'helmet';
import { gzipJson } from './common/gzip.middleware';
import { tuberiaValidacion } from './common/validacion';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

/** LOG_LEVEL: error | warn | log (por defecto) | debug. Los registros salen por la salida estándar. */
export function nivelesDeRegistro(nivel: string | undefined): LogLevel[] {
  const orden: LogLevel[] = ['error', 'warn', 'log', 'debug', 'verbose'];
  const i = orden.indexOf((nivel ?? '').trim().toLowerCase() as LogLevel);
  return orden.slice(0, (i < 0 ? 2 : i) + 1);
}

/** Orígenes permitidos por CORS a partir de CORS_ORIGENES ("https://a,https://b"). Vacío = cualquier origen. */
export function origenesCors(valor: string | undefined): string[] {
  return (valor ?? '').split(',').map((o) => o.trim()).filter(Boolean);
}

/**
 * Configuración HTTP común (la usan main.ts y las pruebas, para probar exactamente lo mismo).
 * Igual que antes de Sprint 4, salvo CORS: si CORS_ORIGENES tiene valores, solo esos orígenes pueden llamar desde un navegador.
 */
export function configurarApp(app: INestApplication, corsOrigenes = process.env.CORS_ORIGENES, entorno = process.env.NODE_ENV) {
  app.use(helmet());
  app.use(gzipJson);
  const origenes = origenesCors(corsOrigenes);
  // La app móvil no usa CORS (solo los navegadores lo aplican). En producción, sin CORS_ORIGENES no se acepta ningún
  // origen de navegador; en desarrollo, vacío = cualquiera (como hasta ahora).
  const abiertoEnDesarrollo = !origenes.length && entorno !== 'production';
  app.enableCors(
    abiertoEnDesarrollo
      ? undefined
      : { origin: origenes.length ? origenes : false, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Authorization', 'Content-Type'] },
  );
  // Solo campos declarados, conversión de tipos y mensajes en español, uno por campo (src/common/validacion.ts).
  app.useGlobalPipes(tuberiaValidacion());
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  app.setGlobalPrefix('api/v1');
}
