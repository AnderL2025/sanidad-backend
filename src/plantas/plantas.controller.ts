import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  ParseIntPipe,
} from '@nestjs/common';
import { PlantasService } from './plantas.service';
import { CreatePlantaDto } from './dto/create-planta.dto';
import { UpdatePlantaDto } from './dto/update-planta.dto';
import { PaginationDto } from '../common/dto/pagination.dto';
import { EstadoPlanta } from './entities/planta.entity';

@Controller()
export class PlantasController {
  constructor(private readonly plantasService: PlantasService) {}

  @Post('plantas')
  create(@Body() dto: CreatePlantaDto) {
    return this.plantasService.create(dto);
  }

  @Get('lotes/:loteId/plantas')
  findByLote(
    @Param('loteId', ParseIntPipe) loteId: number,
    @Query() pagination: PaginationDto,
  ) {
    return this.plantasService.findByLote(loteId, pagination);
  }

  @Get('plantas/:id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.plantasService.findOne(id);
  }

  @Patch('plantas/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePlantaDto) {
    return this.plantasService.update(id, dto);
  }

  @Patch('plantas/:id/estado')
  marcarEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body('estado') estado: EstadoPlanta,
  ) {
    return this.plantasService.marcarEstado(id, estado);
  }
}