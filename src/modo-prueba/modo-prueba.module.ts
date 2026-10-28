import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ModoPruebaController } from './modo-prueba.controller';

/** TEMPORAL: ver modo-prueba.controller.ts. */
@Module({ imports: [AuthModule], controllers: [ModoPruebaController] })
export class ModoPruebaModule {}
