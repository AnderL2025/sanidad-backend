import {
  Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards,
} from '@nestjs/common';
import { PeticionConSesion, SesionGuard } from '../auth/guards/sesion.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PermisosGuard } from '../auth/guards/permisos.guard';
import { Permisos } from '../auth/guards/permisos.decorator';
import { PERMISO_REGISTRO, PERMISOS_CONSULTA } from '../auth/permisos';
import { enteroDeConsulta, valoresDeConsulta } from '../common/validacion';
import { LimiteEscritura, LimiteEscrituraGuard } from '../auth/guards/limite-escritura.guard';
import { CatalogoService } from '../catalogo/catalogo.service';
import { TipoFito } from '../catalogo/entities/fito.entities';
import { AfectacionesService } from './afectaciones.service';
import { CambiarEstadoDto, CrearDeteccionDto, CrearSeguimientoDto, CrearTratamientoDto } from './dto/afectaciones.dto';

// Registrar exige FITO_REGISTRAR (INC-10 del informe de pruebas). Los estudiantes de la carrera lo reciben por
// carrera_permisos (vista v_permisos_efectivos del login); quien solo tiene FITO_CONSULTAR (p. ej. Alimentos) solo consulta.
const REGISTRAR = [PERMISO_REGISTRO];
const CONSULTAR = PERMISOS_CONSULTA;

/** Bitácora fitosanitaria (contrato con el ERP). La identidad sale siempre de la sesión, nunca del body. */
@Controller('fitosanitario')
@UseGuards(SesionGuard, PermisosGuard, RolesGuard)
export class AfectacionesController {
  constructor(private readonly s: AfectacionesService, private readonly catalogo: CatalogoService) {}

  @Get('catalogo')
  @Permisos(...CONSULTAR)
  catalogoActivo(@Query('tipo') tipo?: string) {
    const t = valoresDeConsulta(tipo, 'tipo', ['ENFERMEDAD', 'PLAGA', 'TRATAMIENTO'] as const)?.[0];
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
    return this.s.listar({
      planta_id: enteroDeConsulta(planta, 'planta_id'),
      lote_id: enteroDeConsulta(lote, 'lote_id'),
      estado: valoresDeConsulta(estado, 'estado', ['ABIERTA', 'EN_SEGUIMIENTO', 'RESUELTA', 'ANULADA'] as const),
      tipo: valoresDeConsulta(tipo, 'tipo', ['ENFERMEDAD', 'PLAGA'] as const)?.[0],
      limite: enteroDeConsulta(limite, 'limite'),
    });
  }

  /** Solo lectura: los plazos los configura el docente en Gestión Agronómica. */
  @Get('reinspeccion-dias')
  @Permisos(...CONSULTAR)
  plazosReinspeccion() {
    return this.s.plazosReinspeccion();
  }

  @Get('resumen')
  @Permisos(...CONSULTAR)
  resumen(@Query('lote_id') lote?: string) {
    return this.s.resumen(enteroDeConsulta(lote, 'lote_id'));
  }

  // Declarada ANTES de :id para que "abiertas" no se confunda con un id.
  @Get('afectaciones-abiertas')
  @Permisos(...CONSULTAR)
  abiertas(@Query('planta_id') planta?: string, @Query('lote_id') lote?: string) {
    return this.s.abiertas(enteroDeConsulta(planta, 'planta_id'), enteroDeConsulta(lote, 'lote_id'));
  }

  @Get('afectaciones/:id')
  @Permisos(...CONSULTAR)
  detalle(@Param('id', ParseIntPipe) id: number) {
    return this.s.detalle(id);
  }

  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Post('afectaciones')
  @Permisos(...REGISTRAR)
  detectar(@Body() dto: CrearDeteccionDto, @Req() r: PeticionConSesion) {
    return this.s.registrarDeteccion(r.user, r.authHeader, dto);
  }

  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Post('afectaciones/:id/tratamientos')
  @Permisos(...REGISTRAR)
  tratar(@Param('id', ParseIntPipe) id: number, @Body() dto: CrearTratamientoDto, @Req() r: PeticionConSesion) {
    return this.s.registrarTratamiento(r.user, r.authHeader, id, dto);
  }

  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Post('afectaciones/:id/seguimientos')
  @Permisos(...REGISTRAR)
  seguir(@Param('id', ParseIntPipe) id: number, @Body() dto: CrearSeguimientoDto, @Req() r: PeticionConSesion) {
    return this.s.registrarSeguimiento(r.user, r.authHeader, id, dto);
  }

  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Patch('eventos/:id/estado')
  @Permisos(...CONSULTAR)
  estado(@Param('id', ParseIntPipe) id: number, @Body() dto: CambiarEstadoDto, @Req() r: PeticionConSesion) {
    return this.s.cambiarEstado(r.user, id, dto);
  }
}
