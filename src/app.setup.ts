import { ClassSerializerInterceptor, INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import helmet from 'helmet';
import { gzipJson } from './common/gzip.middleware';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

/** Orígenes permitidos por CORS a partir de CORS_ORIGENES ("https://a,https://b"). Vacío = cualquier origen. */
export function origenesCors(valor: string | undefined): string[] {
  return (valor ?? '').split(',').map((o) => o.trim()).filter(Boolean);
}

/**
 * Configuración HTTP común (la usan main.ts y las pruebas, para probar exactamente lo mismo).
 * Igual que antes de Sprint 4, salvo CORS: si CORS_ORIGENES tiene valores, solo esos orígenes pueden llamar desde un navegador.
 */
export function configurarApp(app: INestApplication, corsOrigenes = process.env.CORS_ORIGENES) {
  app.use(helmet());
  app.use(gzipJson);
  const origenes = origenesCors(corsOrigenes);
  app.enableCors(
    origenes.length
      ? { origin: origenes, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Authorization', 'Content-Type'] }
      : undefined,
  );
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  app.setGlobalPrefix('api/v1');
}
