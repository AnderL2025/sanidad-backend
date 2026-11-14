import { CacheRespuestas } from './llm/cache';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { CONFIG_CHATBOT, ConfigChatbot } from './chatbot.config';
import { BaseConocimientoService } from './conocimiento/base-conocimiento.service';
import { FUENTE_DATOS, FUENTE_LABORES, FuenteDatos, FuenteLabores } from './datos/fuente-datos';
import { PROVEEDOR_LLM, ProveedorLlm } from './llm/proveedor';
import { Orquestador, RespuestaChatbot } from './orquestacion/orquestador';
import { PreguntaDto } from './dto/pregunta.dto';

@Injectable()
export class ChatbotService {
  private readonly log = new Logger('Chatbot');
  private readonly orq: Orquestador;

  constructor(
    @Inject(CONFIG_CHATBOT) cfg: ConfigChatbot,
    private readonly kb: BaseConocimientoService,
    @Inject(FUENTE_DATOS) datos: FuenteDatos,
    @Inject(FUENTE_LABORES) labores: FuenteLabores,
    @Inject(PROVEEDOR_LLM) llm: ProveedorLlm,
  ) {
    this.orq = new Orquestador(
      () => this.kb.kb,
      datos,
      labores,
      llm,
      {
        presupuestoTokens: cfg.presupuestoTokens,
        maxTokensRespuesta: cfg.maxTokensRespuesta,
        historialMaxTurnos: cfg.historialMaxTurnos,
        cache: cfg.cacheMaximo > 0 ? new CacheRespuestas(cfg.cacheMaximo, cfg.cacheMinutos) : undefined,
      },
      () => new Date(),
      { log: (m) => this.log.log(m), warn: (m) => this.log.warn(m) },
    );
  }

  async responder(dto: PreguntaDto, authHeader?: string): Promise<RespuestaChatbot> {
    try {
      void this.kb.kb;
    } catch {
      throw new ServiceUnavailableException('La base de conocimientos del chatbot no está disponible');
    }
    return this.orq.responder({ mensaje: dto.mensaje, historial: dto.historial, loteId: dto.lote_id, authHeader });
  }
}
