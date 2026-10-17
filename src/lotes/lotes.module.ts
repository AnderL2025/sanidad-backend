import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Lote } from './entities/lote.entity';
import { LotesService } from './lotes.service';
import { LotesController } from './lotes.controller';
import { TokenSession } from '../auth/entities/token-session.entity';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Lote, TokenSession]),
    AuthModule,
  ],
  controllers: [LotesController],
  providers: [LotesService],
  exports: [LotesService],   
})
export class LotesModule {}