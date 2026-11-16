import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from './app.module';
import { configurarApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // helmet, CORS (CORS_ORIGENES), validación, filtro de errores y prefijo /api/v1
  configurarApp(app);
  // Cierre ordenado: al detener el servidor se cierran el pool de la BD y las conexiones abiertas.
  app.enableShutdownHooks();

  const port = process.env.PORT || 3007;
  await app.listen(port, '0.0.0.0');
  Logger.log(`API corriendo en puerto ${port}`, 'Bootstrap');
}
bootstrap();
