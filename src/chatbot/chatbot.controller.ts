import { Body, Controller, HttpCode, Post, Req, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/guards/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { ChatbotService } from './chatbot.service';
import { BaseConocimientoService } from './conocimiento/base-conocimiento.service';
import { PreguntaDto } from './dto/pregunta.dto';
import { LimiteChatbotGuard } from './limite.guard';

/** Contrato: docs/CHATBOT_CONTRATO_API.md */
@Controller('chatbot')
@UseGuards(SesionGuard)
export class ChatbotController {
  constructor(
    private readonly chatbot: ChatbotService,
    private readonly kb: BaseConocimientoService,
  ) {}

  /** Pregunta al asistente fitosanitario. Solo consulta: no registra ni modifica nada. */
  @Post('preguntas')
  @HttpCode(200)
  @UseGuards(LimiteChatbotGuard)
  preguntar(@Body() dto: PreguntaDto, @Req() req: any) {
    return this.chatbot.responder(dto, req.authHeader);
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
