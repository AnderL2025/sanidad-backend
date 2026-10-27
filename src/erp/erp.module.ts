import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ErpClient } from './erp.client';

@Module({ imports: [ConfigModule], providers: [ErpClient], exports: [ErpClient] })
export class ErpModule {}
