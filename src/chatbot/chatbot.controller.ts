import { Body, Controller, Get, HttpCode, Post, Query, Req, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/guards/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PeticionConSesion, SesionGuard } from '../auth/guards/sesion.guard';
import { PermisosGuard } from '../auth/guards/permisos.guard';
import { Permisos } from '../auth/guards/permisos.decorator';
import { PERMISOS_CONSULTA } from '../auth/permisos';
import { ChatbotService } from './chatbot.service';
import { BaseConocimientoService } from './conocimiento/base-conocimiento.service';
import { PreguntaDto } from './dto/pregunta.dto';
import { LimiteChatbotGuard } from './limite.guard';

/** Contrato: docs/CHATBOT_CONTRATO_API.md */
@Controller('chatbot')
@UseGuards(SesionGuard, PermisosGuard)
@Permisos(...PERMISOS_CONSULTA) // Anona muestra datos de la granja: los mismos permisos que consultar la bitácora
export class ChatbotController {
  constructor(
    private readonly chatbot: ChatbotService,
    private readonly kb: BaseConocimientoService,
  ) {}

  /** Pregunta al asistente fitosanitario. Solo consulta: no registra ni modifica nada. */
  @Post('preguntas')
  @HttpCode(200)
  @UseGuards(LimiteChatbotGuard)
  preguntar(@Body() dto: PreguntaDto, @Req() req: PeticionConSesion) {
    return this.chatbot.responder(dto, req.authHeader);
  }

  /**
   * Sugerencias de inicio (hasta 4) calculadas con los datos de la BD: labores atrasadas, plantas graves, sensores fuera
   * de rango o desactualizados, lotes sin inspección. Solo lectura, sin modelo, caché de 60 s por lote.
   */
  @Get('sugerencias')
  sugerencias(@Query('lote_id') loteId: string | undefined, @Req() req: PeticionConSesion) {
    const id = loteId && /^\d+$/.test(loteId) ? Number(loteId) : null;
    return this.chatbot.sugerencias(id, req.authHeader);
  }

  /**
   * «Resumen de hoy» de la portada: labores atrasadas, plantas severas sin seguimiento reciente, sensores fuera del rango
   * configurado o desactualizados y lotes sin inspección (plazos de las alertas de la base). Solo lectura, sin modelo.
   */
  @Get('avisos')
  async avisos(@Query('lote_id') loteId: string | undefined, @Req() req: PeticionConSesion) {
    const id = loteId && /^\d+$/.test(loteId) ? Number(loteId) : null;
    try {
      const a = await this.chatbot.avisos(id, req.authHeader);
      return { avisos: a.slice(0, 6).map(({ tipo, texto, pregunta, lote_id }) => ({ tipo, texto, pregunta, lote_id })) };
    } catch {
      return { avisos: [] };
    }
  }

  /** Vuelve a leer conocimiento/ y reglas/ sin reiniciar el servidor. Si un archivo está roto, sigue la versión anterior. */
  @Post('reindexar')
  @HttpCode(200)
  @UseGuards(RolesGuard)
  @Roles('DOCENTE', 'ADMINISTRADOR')
  reindexar() {
    try {
      return this.kb.recargar();
    } catch (e) {
      throw new UnprocessableEntityException(`No se pudo recargar; se mantiene la versión anterior. ${(e as Error).message}`);
    }
  }
}
