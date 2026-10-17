import { Controller, Get, Post, Param, Body, Query, ParseIntPipe } from '@nestjs/common';
import { ActividadesService } from './actividades.service';
import { CreateTareaDto } from './dto/create-tarea.dto';
import { CreateRegistroDto } from './dto/create-registro.dto';
import { PaginationDto } from '../common/dto/pagination.dto';

@Controller()
export class ActividadesController {
  constructor(private readonly actividadesService: ActividadesService) {}

  @Post('tareas')
  createTarea(@Body() dto: CreateTareaDto) {
    return this.actividadesService.createTarea(dto);
  }

  @Post('registros')
  createRegistro(@Body() dto: CreateRegistroDto) {
    return this.actividadesService.createRegistro(dto);
  }

  @Get('lotes/:loteId/actividades')
  findPorLote(
    @Param('loteId', ParseIntPipe) loteId: number,
    @Query() pagination: PaginationDto,
  ) {
    return this.actividadesService.findTareasPorLote(loteId, pagination);
  }

  @Get('tareas/:id')
  findDetalle(@Param('id', ParseIntPipe) id: number) {
    return this.actividadesService.findTareaConDetalle(id);
  }

  @Get('tipos-tarea')
  findTipos() {
    return this.actividadesService.findTiposTarea();
  }
}