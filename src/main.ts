import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';
import { configurarApp, nivelesDeRegistro } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Después de crear la app el .env ya está cargado (ConfigModule): el nivel puede venir de ahí.
  app.useLogger(nivelesDeRegistro(process.env.LOG_LEVEL));
  // helmet, CORS (CORS_ORIGENES), validación, filtro de errores y prefijo /api/v1
  configurarApp(app);
  // Cierre ordenado: al detener el servidor se cierran el pool de la BD y las conexiones abiertas.
  app.enableShutdownHooks();

  const port = process.env.PORT || 3007;
  await app.listen(port, '0.0.0.0');
  Logger.log(`API corriendo en puerto ${port}`, 'Bootstrap');
}

// Falla rápido y con un mensaje claro (variable que falta, BD que no responde, puerto ocupado) en vez de quedar a medias.
bootstrap().catch((e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  Logger.error(`Sanidad no pudo arrancar: ${m}`, undefined, 'Bootstrap');
  process.exit(1);
});
