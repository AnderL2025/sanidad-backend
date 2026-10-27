import { Module } from '@nestjs/common';
import { AfectacionesModule } from '../afectaciones/afectaciones.module';
import { AuthModule } from '../auth/auth.module';
import { FitosanitarioService } from './fitosanitario.service';
import { FitosanitarioController } from './fitosanitario.controller';

@Module({
  imports: [AfectacionesModule, AuthModule],
  controllers: [FitosanitarioController],
  providers: [FitosanitarioService],
  exports: [FitosanitarioService],
})
export class FitosanitarioModule {}
