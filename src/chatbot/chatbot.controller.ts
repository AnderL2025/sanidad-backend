import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Roles } from '../auth/guards/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { ChatbotService } from './chatbot.service';
import { BaseConocimientoService } from './conocimiento/base-conocimiento.service';
import { PreguntaDto } from './dto/pregunta.dto';

@Controller('chatbot')
@UseGuards(SesionGuard)
export class ChatbotController {
  constructor(
    private readonly chatbotService: ChatbotService,
    private readonly kb: BaseConocimientoService,
  ) {}

  @Post('preguntar')
  preguntar(@Body() dto: PreguntaDto) {
    return this.chatbotService.responder(dto);
  }

  /** Vuelve a leer conocimiento/ y reglas/ sin reiniciar el servidor. */
  @Post('reindexar')
  @HttpCode(200)
  @UseGuards(RolesGuard)
  @Roles('DOCENTE', 'ADMINISTRADOR')
  reindexar() {
    return this.kb.recargar();
  }
}
