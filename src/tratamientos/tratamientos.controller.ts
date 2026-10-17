import { Controller, Get, Param } from '@nestjs/common';
import { TratamientosService } from './tratamientos.service';

@Controller('tratamientos')
export class TratamientosController {
  constructor(private readonly tratamientosService: TratamientosService) {}

  @Get('enfermedad/:id/productos')
  productosParaEnfermedad(@Param('id') id: string) {
    return this.tratamientosService.productosParaEnfermedad(id);
  }

  @Get('plaga/:id/productos')
  productosParaPlaga(@Param('id') id: string) {
    return this.tratamientosService.productosParaPlaga(id);
  }
}