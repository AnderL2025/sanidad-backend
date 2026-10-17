import { Module } from '@nestjs/common';
import { EnfermedadesModule } from '../enfermedades/enfermedades.module';
import { PlagasModule } from '../plagas/plagas.module';
import { TratamientosService } from './tratamientos.service';
import { TratamientosController } from './tratamientos.controller';

@Module({
  imports: [EnfermedadesModule, PlagasModule],
  controllers: [TratamientosController],
  providers: [TratamientosService],
  exports: [TratamientosService],
})
export class TratamientosModule {}