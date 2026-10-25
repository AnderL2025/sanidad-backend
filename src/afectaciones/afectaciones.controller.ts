import { Body, Controller, Get, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { AfectacionesService } from './afectaciones.service';
import { CreateAfectacionEnfermedadDto } from './dto/create-afectacion-enfermedad.dto';
import { CreateAfectacionPlagaDto } from './dto/create-afectacion-plaga.dto';

@Controller()
@UseGuards(JwtGuard)
export class AfectacionesController {
  constructor(private readonly service: AfectacionesService) {}

  // El responsable es SIEMPRE el usuario del token, no lo que venga en el body.
  @Post('afectaciones/enfermedades')
  registrarEnfermedad(@Body() dto: CreateAfectacionEnfermedadDto, @Req() req: any) {
    const { enfermedadId, ...resto } = dto;
    return this.service.registrar('ENFERMEDAD', { ...resto, codigo: enfermedadId, usuarioId: req.user.sub });
  }

  @Post('afectaciones/plagas')
  registrarPlaga(@Body() dto: CreateAfectacionPlagaDto, @Req() req: any) {
    const { plagaId, ...resto } = dto;
    return this.service.registrar('PLAGA', { ...resto, codigo: plagaId, usuarioId: req.user.sub });
  }

  @Get('plantas/:id/enfermedades')
  enfermedadesPorPlanta(@Param('id', ParseIntPipe) id: number) {
    return this.service.listarPorPlanta('ENFERMEDAD', id);
  }

  @Get('lotes/:id/enfermedades')
  enfermedadesPorLote(@Param('id', ParseIntPipe) id: number) {
    return this.service.listarPorLote('ENFERMEDAD', id);
  }

  @Get('plantas/:id/plagas')
  plagasPorPlanta(@Param('id', ParseIntPipe) id: number) {
    return this.service.listarPorPlanta('PLAGA', id);
  }

  @Get('lotes/:id/plagas')
  plagasPorLote(@Param('id', ParseIntPipe) id: number) {
    return this.service.listarPorLote('PLAGA', id);
  }
}
