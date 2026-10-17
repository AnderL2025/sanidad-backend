import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { TokenSession } from '../auth/entities/token-session.entity';
import { CatalogoController } from './catalogo.controller';
import { CatalogoService } from './catalogo.service';
import { FitoCatalogo } from './entities/fito.entities';

@Module({
  imports: [TypeOrmModule.forFeature([FitoCatalogo, TokenSession]), AuthModule],
  controllers: [CatalogoController],
  providers: [CatalogoService],
  exports: [CatalogoService],
})
export class CatalogoModule {}
