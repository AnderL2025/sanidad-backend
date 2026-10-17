import { Body, Controller, Get, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { AfectacionesEnfermedadService } from './afectaciones-enfermedad.service';
import { CreateAfectacionEnfermedadDto } from './dto/create-afectacion-enfermedad.dto';

@Controller()
@UseGuards(JwtGuard)
export class AfectacionesEnfermedadController {
  constructor(private readonly service: AfectacionesEnfermedadService) {}

  @Post('afectaciones/enfermedades')
  registrar(@Body() dto: CreateAfectacionEnfermedadDto, @Req() req: any) {
    // El responsable es SIEMPRE el usuario del token, no lo que venga en el body.
    return this.service.registrar({ ...dto, usuarioId: req.user.sub });
  }

  @Get('plantas/:id/enfermedades')
  porPlanta(@Param('id', ParseIntPipe) id: number) {
    return this.service.listarPorPlanta(id);
  }

  @Get('lotes/:id/enfermedades')
  porLote(@Param('id', ParseIntPipe) id: number) {
    return this.service.listarPorLote(id);
  }
}
