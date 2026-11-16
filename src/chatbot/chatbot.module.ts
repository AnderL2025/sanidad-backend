import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AfectacionesModule } from '../afectaciones/afectaciones.module';
import { AuthModule } from '../auth/auth.module';
import { CONFIG_CHATBOT, ConfigChatbot, leerConfigChatbot } from './chatbot.config';
import { ChatbotController } from './chatbot.controller';
import { ChatbotService } from './chatbot.service';
import { BaseConocimientoService } from './conocimiento/base-conocimiento.service';
import { FUENTE_DATOS, FUENTE_LABORES } from './datos/fuente-datos';
import { FuenteDatosPostgres } from './datos/fuente-datos.postgres';
import { LaboresErpClient } from './datos/labores.client';
import { LimiteChatbotGuard } from './limite.guard';
import { PROVEEDOR_LLM } from './llm/proveedor';
import { crearProveedorLimitado, ProveedorMock } from './llm/proveedores';
import { ProveedorConDisyuntor } from './llm/disyuntor';

@Module({
  imports: [ConfigModule, AfectacionesModule, AuthModule],
  controllers: [ChatbotController],
  providers: [
    { provide: CONFIG_CHATBOT, inject: [ConfigService], useFactory: leerConfigChatbot },
    {
      provide: PROVEEDOR_LLM,
      inject: [CONFIG_CHATBOT],
      useFactory: (cfg: ConfigChatbot) => {
        try {
          // Disyuntor: con fallos repetidos se salta el modelo un rato (respuesta inmediata del redactor propio).
          const p = new ProveedorConDisyuntor(crearProveedorLimitado(cfg));
          new Logger('Chatbot').log(`Modelo: ${p.nombre} (${p.modelo}); límites: ${cfg.llmPeticionesPorMinuto || '∞'}/min, ${cfg.llmTokensPorMinuto || '∞'} tokens/min, ${cfg.llmPeticionesPorDia || '∞'}/día`);
          return p;
        } catch (e) {
          // Sin clave o mal configurado: el backend arranca igual y el chatbot responde con el borrador del sistema.
          new Logger('Chatbot').error(`${(e as Error).message}; se usa el modelo "mock"`);
          return new ProveedorMock();
        }
      },
    },
    { provide: FUENTE_DATOS, useClass: FuenteDatosPostgres },
    { provide: FUENTE_LABORES, useClass: LaboresErpClient },
    BaseConocimientoService,
    LimiteChatbotGuard,
    ChatbotService,
  ],
  exports: [ChatbotService],
})
export class ChatbotModule {}
