import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { envValidationSchema } from './config/env.validation';
import { opcionesBaseDeDatos } from './config/base-datos.config';
import { FitosanitarioModule } from './fitosanitario/fitosanitario.module';
import { ChatbotModule } from './chatbot/chatbot.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { CatalogoModule } from './catalogo/catalogo.module';
import { AfectacionesModule } from './afectaciones/afectaciones.module';
import { ModoPruebaModule } from './modo-prueba/modo-prueba.module'; // TEMPORAL

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
    }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      // DEPLOY-01: pool, tiempos y SSL desde el entorno (src/config/base-datos.config.ts).
      useFactory: (configService: ConfigService) => opcionesBaseDeDatos((k) => configService.get(k)),
    }),
    FitosanitarioModule,
    ChatbotModule,
    HealthModule,
    AuthModule,
    CatalogoModule,
    AfectacionesModule,
    ModoPruebaModule, // TEMPORAL: lotes/plantas sin ERP
  ],
})
export class AppModule {}