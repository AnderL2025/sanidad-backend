import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnfermedadesService } from './enfermedades.service';
import { EnfermedadesController } from './enfermedades.controller';
import { AfectacionesEnfermedadService } from './afectaciones-enfermedad.service';
import { AfectacionesEnfermedadController } from './afectaciones-enfermedad.controller';
import { Planta } from '../plantas/entities/planta.entity';
import { Lote } from '../lotes/entities/lote.entity';
import { Usuario } from '../usuarios/entities/usuario.entity';
import { Tarea } from '../actividades/entities/tarea.entity';
import { Registro } from '../actividades/entities/registro.entity';
import { TipoTarea } from '../actividades/entities/tipo-tarea.entity';
import { TokenSession } from '../auth/entities/token-session.entity';
import { AuthModule } from '../auth/auth.module';
import { CatalogoModule } from '../catalogo/catalogo.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Planta, Lote, Usuario, Tarea, Registro, TipoTarea, TokenSession]),
    AuthModule,
    CatalogoModule,
  ],
  controllers: [EnfermedadesController, AfectacionesEnfermedadController],
  providers: [EnfermedadesService, AfectacionesEnfermedadService],
  exports: [EnfermedadesService],
})
export class EnfermedadesModule {}
