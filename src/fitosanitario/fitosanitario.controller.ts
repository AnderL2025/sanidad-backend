import { Controller, Get, Param, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { enteroDeConsulta } from '../common/validacion';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { PermisosGuard } from '../auth/guards/permisos.guard';
import { Permisos } from '../auth/guards/permisos.decorator';
import { PERMISOS_CONSULTA } from '../auth/permisos';
import { FitosanitarioService } from './fitosanitario.service';

@Controller('fitosanitario')
@UseGuards(SesionGuard, PermisosGuard)
@Permisos(...PERMISOS_CONSULTA)
export class FitosanitarioController {
  constructor(private readonly s: FitosanitarioService) {}

  @Get('lotes/:id/contexto')
  contexto(@Param('id', ParseIntPipe) id: number, @Query('limite') limite?: string) {
    // Antes «limite=abc» se convertía en silencio en 10 (DefaultValuePipe trata NaN como ausente).
    return this.s.obtenerContexto(id, Math.min(enteroDeConsulta(limite, 'limite') ?? 10, 500));
  }
}
