import { Module } from '@nestjs/common';
import { LotesModule } from '../lotes/lotes.module';
import { SensoresModule } from '../sensores/sensores.module';
import { ActividadesModule } from '../actividades/actividades.module';
import { FitosanitarioService } from './fitosanitario.service';
import { FitosanitarioController } from './fitosanitario.controller';

@Module({
  imports: [LotesModule, SensoresModule, ActividadesModule],
  controllers: [FitosanitarioController],
  providers: [FitosanitarioService],
  exports: [FitosanitarioService],
})
export class FitosanitarioModule {}