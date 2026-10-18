import { Body, Controller, HttpCode, NotFoundException, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/guards/roles.decorator';
import { CatalogoService } from './catalogo.service';
import { FichaDto } from './dto/catalogo.dto';
import { TipoFito } from './entities/fito.entities';

const EDITORES = ['ADMINISTRADOR', 'DOCENTE'];

/** Lectura: cualquier usuario autenticado. Alta/edición/baja: solo ADMINISTRADOR y DOCENTE. */
@Controller('catalogo')
@UseGuards(JwtGuard, RolesGuard)
export class CatalogoController {
  constructor(private readonly s: CatalogoService) {}

  private tipo(ruta: string): TipoFito {
    const t = ({ enfermedades: 'ENFERMEDAD', plagas: 'PLAGA', tratamientos: 'TRATAMIENTO' } as Record<string, TipoFito>)[ruta];
    if (!t) throw new NotFoundException(`Ruta de catálogo desconocida: ${ruta}`);
    return t;
  }

  // ruta = enfermedades | plagas | tratamientos
  @Get(':ruta')
  listar(
    @Param('ruta') ruta: string,
    @Query('inactivos') i?: string,
    @Query('q') q?: string,
    @Query('limite') limite?: string,
  ) {
    return this.s.listar(this.tipo(ruta), i === 'true', q, limite ? parseInt(limite, 10) || undefined : undefined);
  }

  @Get(':ruta/:id')
  uno(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number) {
    return this.s.obtener(this.tipo(ruta), id);
  }

  @Get(':ruta/:id/tratamientos')
  async tratamientos(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number) {
    const tipo = this.tipo(ruta);
    if (tipo === 'TRATAMIENTO') throw new NotFoundException('Ruta inválida');
    await this.s.obtener(tipo, id);
    return this.s.tratamientosDe(id);
  }

  @Post(':ruta')
  @Roles(...EDITORES)
  crear(@Param('ruta') ruta: string, @Body() dto: FichaDto, @Req() r: any) {
    return this.s.crear(this.tipo(ruta), dto, r.user.sub);
  }

  @Patch(':ruta/:id')
  @Roles(...EDITORES)
  editar(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number, @Body() dto: FichaDto, @Req() r: any) {
    return this.s.editar(this.tipo(ruta), id, dto, r.user.sub);
  }

  @Post(':ruta/:id/restaurar')
  @HttpCode(200)
  @Roles(...EDITORES)
  restaurar(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number, @Req() r: any) {
    return this.s.restaurar(this.tipo(ruta), id, r.user.sub);
  }

  @Delete(':ruta/:id')
  @Roles(...EDITORES)
  desactivar(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number, @Req() r: any) {
    return this.s.desactivar(this.tipo(ruta), id, r.user.sub);
  }
}
