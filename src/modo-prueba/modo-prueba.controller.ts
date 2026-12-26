import { Controller, Get, NotFoundException, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { PermisosGuard } from '../auth/guards/permisos.guard';
import { Permisos } from '../auth/guards/permisos.decorator';
import { PERMISOS_CONSULTA } from '../auth/permisos';

/**
 * TEMPORAL — solo para probar la app mientras el ERP (puerto 3006) no está disponible.
 * Lee lotes y plantas (de solo lectura) de las mismas tablas que usa el ERP, con el mismo formato.
 * Para quitarlo: borrar esta carpeta y su línea en app.module.ts, y en la app poner
 * LOTES_DE_SANIDAD=false (api_config.dart).
 */
@Controller('modo-prueba')
@UseGuards(SesionGuard, PermisosGuard)
@Permisos(...PERMISOS_CONSULTA)
export class ModoPruebaController {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** Con MODO_PRUEBA_LOTES=false (servidor con ERP real) estas rutas no existen. */
  private disponible() {
    if (process.env.MODO_PRUEBA_LOTES === 'false') throw new NotFoundException('Ruta no encontrada');
  }

  @Get('lotes')
  lotes() {
    this.disponible();
    return this.ds.query(
      `SELECT l.id, l.codigo_lote, l.nombre_lote, l.ubicacion, l.area_hectareas, l.estado,
              to_char(l.fecha_inicio_registro, 'YYYY-MM-DD') AS fecha_inicio_registro,
              (SELECT COUNT(*)::int FROM plantas p WHERE p.lote_id = l.id) AS total_plantas
         FROM lotes l ORDER BY l.codigo_lote`,
    );
  }

  @Get('lotes/:id/plantas')
  plantas(@Param('id', ParseIntPipe) id: number) {
    this.disponible();
    return this.ds.query(
      `SELECT id, lote_id, codigo_planta, to_char(fecha_siembra, 'YYYY-MM-DD') AS fecha_siembra, estado_planta, fila, columna
         FROM plantas WHERE lote_id = $1 ORDER BY codigo_planta`,
      [id],
    );
  }
}
