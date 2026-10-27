import { Controller, DefaultValuePipe, Get, Param, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { FitosanitarioService } from './fitosanitario.service';

@Controller('fitosanitario')
@UseGuards(SesionGuard)
export class FitosanitarioController {
  constructor(private readonly s: FitosanitarioService) {}

  @Get('lotes/:id/contexto')
  contexto(@Param('id', ParseIntPipe) id: number, @Query('limite', new DefaultValuePipe(10), ParseIntPipe) limite: number) {
    return this.s.obtenerContexto(id, limite);
  }
}
