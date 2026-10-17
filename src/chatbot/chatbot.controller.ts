import { Controller, Post, Body } from '@nestjs/common';
import { ChatbotService } from './chatbot.service';
import { PreguntaDto } from './dto/pregunta.dto';

@Controller('chatbot')
export class ChatbotController {
  constructor(private readonly chatbotService: ChatbotService) {}

  @Post('preguntar')
  preguntar(@Body() dto: PreguntaDto) {
    return this.chatbotService.responder(dto);
  }
}