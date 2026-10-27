import {
  Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermisosGuard } from '../auth/guards/permisos.guard';
import { Permisos } from '../auth/guards/permisos.decorator';
import { CatalogoService } from '../catalogo/catalogo.service';
import { TipoFito } from '../catalogo/entities/fito.entities';
import { AfectacionesService } from './afectaciones.service';
import { CambiarEstadoDto, CrearDeteccionDto, CrearSeguimientoDto, CrearTratamientoDto } from './dto/afectaciones.dto';

// Hoy el ESTUDIANTE tiene FITO_CONSULTAR pero no FITO_REGISTRAR en la BD, y es quien registra en campo:
// se acepta cualquiera de los dos hasta que se defina con el dueño del ERP.
const REGISTRAR = ['FITO_REGISTRAR', 'FITO_CONSULTAR'];
const CONSULTAR = ['FITO_CONSULTAR', 'FITO_REGISTRAR', 'FITO_CONOCIMIENTO'];

/** Bitácora fitosanitaria (contrato con el ERP). La identidad sale siempre de la sesión, nunca del body. */
@Controller('fitosanitario')
@UseGuards(SesionGuard, PermisosGuard, RolesGuard)
export class AfectacionesController {
  constructor(private readonly s: AfectacionesService, private readonly catalogo: CatalogoService) {}

  @Get('catalogo')
  @Permisos(...CONSULTAR)
  catalogoActivo(@Query('tipo') tipo?: string) {
    const t = tipo?.toUpperCase();
    if (t && !['ENFERMEDAD', 'PLAGA', 'TRATAMIENTO'].includes(t)) return [];
    return t ? this.catalogo.listar(t as TipoFito) : Promise.all(['ENFERMEDAD', 'PLAGA', 'TRATAMIENTO'].map((x) => this.catalogo.listar(x as TipoFito))).then((a) => a.flat());
  }

  @Get('afectaciones')
  @Permisos(...CONSULTAR)
  listar(
    @Query('planta_id') planta?: string,
    @Query('lote_id') lote?: string,
    @Query('estado') estado?: string,
    @Query('tipo') tipo?: string,
    @Query('limite') limite?: string,
  ) {
    const t = tipo?.toUpperCase();
    return this.s.listar({
      planta_id: planta ? parseInt(planta, 10) || undefined : undefined,
      lote_id: lote ? parseInt(lote, 10) || undefined : undefined,
      estado: estado ? estado.toUpperCase().split(',').map((x) => x.trim()) : undefined,
      tipo: t === 'ENFERMEDAD' || t === 'PLAGA' ? t : undefined,
      limite: limite ? parseInt(limite, 10) || undefined : undefined,
    });
  }

  @Get('resumen')
  @Permisos(...CONSULTAR)
  resumen(@Query('lote_id') lote?: string) {
    return this.s.resumen(lote ? parseInt(lote, 10) || undefined : undefined);
  }

  // Declarada ANTES de :id para que "abiertas" no se confunda con un id.
  @Get('afectaciones-abiertas')
  @Permisos(...CONSULTAR)
  abiertas(@Query('planta_id') planta?: string, @Query('lote_id') lote?: string) {
    return this.s.abiertas(planta ? parseInt(planta, 10) || undefined : undefined, lote ? parseInt(lote, 10) || undefined : undefined);
  }

  @Get('afectaciones/:id')
  @Permisos(...CONSULTAR)
  detalle(@Param('id', ParseIntPipe) id: number) {
    return this.s.detalle(id);
  }

  @Post('afectaciones')
  @Permisos(...REGISTRAR)
  detectar(@Body() dto: CrearDeteccionDto, @Req() r: any) {
    return this.s.registrarDeteccion(r.user, r.authHeader, dto);
  }

  @Post('afectaciones/:id/tratamientos')
  @Permisos(...REGISTRAR)
  tratar(@Param('id', ParseIntPipe) id: number, @Body() dto: CrearTratamientoDto, @Req() r: any) {
    return this.s.registrarTratamiento(r.user, r.authHeader, id, dto);
  }

  @Post('afectaciones/:id/seguimientos')
  @Permisos(...REGISTRAR)
  seguir(@Param('id', ParseIntPipe) id: number, @Body() dto: CrearSeguimientoDto, @Req() r: any) {
    return this.s.registrarSeguimiento(r.user, r.authHeader, id, dto);
  }

  @Patch('eventos/:id/estado')
  @Permisos(...CONSULTAR)
  estado(@Param('id', ParseIntPipe) id: number, @Body() dto: CambiarEstadoDto, @Req() r: any) {
    return this.s.cambiarEstado(r.user, id, dto);
  }
}
