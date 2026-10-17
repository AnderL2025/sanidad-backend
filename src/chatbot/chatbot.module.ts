import { Module } from '@nestjs/common';
import { FitosanitarioModule } from '../fitosanitario/fitosanitario.module';
import { ChatbotService } from './chatbot.service';
import { ChatbotController } from './chatbot.controller';

@Module({
  imports: [FitosanitarioModule],
  controllers: [ChatbotController],
  providers: [ChatbotService],
  exports: [ChatbotService],
})
export class ChatbotModule {}