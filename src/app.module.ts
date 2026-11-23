import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { envValidationSchema } from './config/env.validation';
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
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('DB_HOST'),
        port: configService.get<number>('DB_PORT'),
        username: configService.get<string>('DB_USERNAME'),
        password: configService.get<string>('DB_PASSWORD'),
        database: configService.get<string>('DB_NAME'),
        autoLoadEntities: true,
        synchronize: false,
        // Pool dimensionado y sin fugas (Fase 6 del chatbot): conexiones ociosas se cierran; no se espera eternamente.
        extra: {
          max: Number(configService.get<string>('DB_POOL_MAX') ?? 10),
          idleTimeoutMillis: 30_000,
          connectionTimeoutMillis: 5_000,
          // Ninguna consulta puede quedarse colgada con una conexión del pool (la más pesada de hoy tarda < 5 ms).
          statement_timeout: Number(configService.get<string>('DB_STATEMENT_TIMEOUT_MS') ?? 15_000),
        },
      }),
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