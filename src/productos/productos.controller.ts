import { Controller, Get, Param, Query, ParseIntPipe } from '@nestjs/common';
import { ProductosService } from './productos.service';
import { PaginationDto } from '../common/dto/pagination.dto';

@Controller('productos')
export class ProductosController {
  constructor(private readonly productosService: ProductosService) {}

  @Get()
  findAll(@Query() pagination: PaginationDto) {
    return this.productosService.findAll(pagination);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.productosService.findOne(id);
  }
}