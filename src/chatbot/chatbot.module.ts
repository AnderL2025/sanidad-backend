import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { FitosanitarioModule } from '../fitosanitario/fitosanitario.module';
import { CONFIG_CHATBOT, leerConfigChatbot } from './chatbot.config';
import { ChatbotController } from './chatbot.controller';
import { ChatbotService } from './chatbot.service';
import { BaseConocimientoService } from './conocimiento/base-conocimiento.service';

@Module({
  imports: [ConfigModule, FitosanitarioModule, AuthModule],
  controllers: [ChatbotController],
  providers: [
    { provide: CONFIG_CHATBOT, inject: [ConfigService], useFactory: leerConfigChatbot },
    BaseConocimientoService,
    ChatbotService,
  ],
  exports: [ChatbotService],
})
export class ChatbotModule {}
