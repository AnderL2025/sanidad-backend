import { Controller, Get, Param, Query } from '@nestjs/common';
import { PlagasService } from './plagas.service';

@Controller('plagas')
export class PlagasController {
  constructor(private readonly plagasService: PlagasService) {}

  @Get()
  findAll() {
    return this.plagasService.findAll();
  }

  @Get('buscar')
  buscar(@Query('sintoma') sintoma: string) {
    return this.plagasService.buscarPorSintoma(sintoma ?? '');
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.plagasService.findById(id);
  }
}