import { Controller, Post, Body, UseGuards } from '@nestjs/common';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { ChatbotService } from './chatbot.service';
import { PreguntaDto } from './dto/pregunta.dto';

@Controller('chatbot')
@UseGuards(SesionGuard)
export class ChatbotController {
  constructor(private readonly chatbotService: ChatbotService) {}

  @Post('preguntar')
  preguntar(@Body() dto: PreguntaDto) {
    return this.chatbotService.responder(dto);
  }
}