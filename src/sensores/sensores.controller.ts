import { Controller, Get, Param, Query, ParseIntPipe } from '@nestjs/common';
import { SensoresService } from './sensores.service';
import { QueryLecturasDto } from './dto/query-lecturas.dto';

@Controller('sensores')
export class SensoresController {
  constructor(private readonly sensoresService: SensoresService) {}

  @Get('lote/:loteId/condiciones')
  condicionesActuales(@Param('loteId', ParseIntPipe) loteId: number) {
    return this.sensoresService.condicionesActualesPorLote(loteId);
  }

  @Get(':id/historial')
  historial(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: QueryLecturasDto,
  ) {
    return this.sensoresService.historialLecturas(id, query);
  }

  @Get('dispositivo/:dispositivoId')
  porDispositivo(@Param('dispositivoId', ParseIntPipe) dispositivoId: number) {
    return this.sensoresService.findSensoresPorDispositivo(dispositivoId);
  }
}