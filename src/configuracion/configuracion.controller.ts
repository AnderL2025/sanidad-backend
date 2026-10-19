import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { IsInt, Max, Min } from 'class-validator';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/guards/roles.decorator';
import { ConfiguracionService } from './configuracion.service';

class ReinspeccionDto {
  @IsInt() @Min(1) @Max(365) dias: number;
}

/** Lectura: cualquier usuario autenticado. Cambio: solo ADMINISTRADOR y DOCENTE. */
@Controller('configuracion')
@UseGuards(JwtGuard, RolesGuard)
export class ConfiguracionController {
  constructor(private readonly s: ConfiguracionService) {}

  @Get('reinspeccion')
  ver() {
    return this.s.reinspeccion();
  }

  @Patch('reinspeccion')
  @Roles('ADMINISTRADOR', 'DOCENTE')
  cambiar(@Body() dto: ReinspeccionDto, @Req() r: any) {
    return this.s.definirReinspeccion(dto.dias, r.user.sub);
  }
}
