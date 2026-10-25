import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { envValidationSchema } from './config/env.validation';
import { LotesModule } from './lotes/lotes.module';
import { PlantasModule } from './plantas/plantas.module';
import { SensoresModule } from './sensores/sensores.module';
import { FitosanitarioModule } from './fitosanitario/fitosanitario.module';
import { ChatbotModule } from './chatbot/chatbot.module';
import { EnfermedadesModule } from './enfermedades/enfermedades.module';
import { PlagasModule } from './plagas/plagas.module';
import { ProductosModule } from './productos/productos.module';
import { TratamientosModule } from './tratamientos/tratamientos.module';
import { ActividadesModule } from './actividades/actividades.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { CatalogoModule } from './catalogo/catalogo.module';
import { AfectacionesModule } from './afectaciones/afectaciones.module';
import { ConfiguracionModule } from './configuracion/configuracion.module';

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
      }),
    }),
    LotesModule,
    PlantasModule,
    SensoresModule,
    FitosanitarioModule,
    ChatbotModule,
    EnfermedadesModule,
    PlagasModule,
    ProductosModule,
    TratamientosModule,
    ActividadesModule,
    UsuariosModule,
    HealthModule,
    AuthModule,
    CatalogoModule,
    ConfiguracionModule,
    AfectacionesModule,
  ],
})
export class AppModule {}