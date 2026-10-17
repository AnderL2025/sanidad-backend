import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Sensor } from './entities/sensor.entity';
import { Lectura } from './entities/lectura.entity';
import { Dispositivo } from './entities/dispositivo.entity';
import { SensoresService } from './sensores.service';
import { SensoresController } from './sensores.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Sensor, Lectura, Dispositivo])],
  controllers: [SensoresController],
  providers: [SensoresService],
  exports: [SensoresService],
})
export class SensoresModule {}