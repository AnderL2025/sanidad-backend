import { Controller, Get, Param, Query, ParseIntPipe, DefaultValuePipe } from '@nestjs/common';
import { FitosanitarioService } from './fitosanitario.service';

@Controller('lotes')
export class FitosanitarioController {
  constructor(private readonly fitosanitarioService: FitosanitarioService) {}

  @Get(':id/contexto')
  obtenerContexto(
    @Param('id', ParseIntPipe) id: number,
    @Query('limite', new DefaultValuePipe(10), ParseIntPipe) limite: number,
  ) {
    return this.fitosanitarioService.obtenerContexto(id, limite);
  }
}