import { Module, OnModuleInit, Logger } from '@nestjs/common';
import { InjectDataSource, TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AuthModule } from '../auth/auth.module';
import { CatalogoModule } from '../catalogo/catalogo.module';
import { ErpModule } from '../erp/erp.module';
import { AfectacionesController } from './afectaciones.controller';
import { AfectacionesService } from './afectaciones.service';
import { FitoAfectacion } from './fito-afectacion.entity';

@Module({
  imports: [TypeOrmModule.forFeature([FitoAfectacion]), AuthModule, CatalogoModule, ErpModule],
  controllers: [AfectacionesController],
  providers: [AfectacionesService],
  exports: [AfectacionesService],
})
export class AfectacionesModule implements OnModuleInit {
  private readonly log = new Logger('Afectaciones');
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** Columnas propias de Sanidad para no duplicar registros al reintentar/sincronizar. No alteran el contrato del ERP. */
  async onModuleInit() {
    try {
      await this.ds.query('ALTER TABLE fito_afectaciones ADD COLUMN IF NOT EXISTS id_cliente uuid');
      await this.ds.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_fito_afect_id_cliente ON fito_afectaciones (id_cliente) WHERE id_cliente IS NOT NULL');
      // v13: uuid de cada evento (ver db/sanidad_extra.sql). Las filas existentes reciben uno al agregar la columna.
      await this.ds.query('ALTER TABLE fito_afectaciones ADD COLUMN IF NOT EXISTS uuid uuid NOT NULL DEFAULT gen_random_uuid()');
      await this.ds.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_fito_afect_uuid ON fito_afectaciones (uuid)');
    } catch (e) {
      this.log.error(`No se pudo preparar id_cliente/uuid (¿aplicaste db/contrato_sanidad.sql?): ${(e as Error).message}`);
    }
  }
}
