import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { FitosanitarioModule } from '../fitosanitario/fitosanitario.module';
import { ChatbotService } from './chatbot.service';
import { ChatbotController } from './chatbot.controller';

@Module({
  imports: [FitosanitarioModule, AuthModule],
  controllers: [ChatbotController],
  providers: [ChatbotService],
  exports: [ChatbotService],
})
export class ChatbotModule {}