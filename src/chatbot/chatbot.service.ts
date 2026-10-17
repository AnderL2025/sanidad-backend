import { Injectable } from '@nestjs/common';
import { FitosanitarioService } from '../fitosanitario/fitosanitario.service';
import { PreguntaDto } from './dto/pregunta.dto';

@Injectable()
export class ChatbotService {
  constructor(private readonly fitosanitarioService: FitosanitarioService) {}

  /**
   * STUB temporal. Fase 4 reemplazará esto por:
   * 1) clasificación de intención,
   * 2) consulta RAG sobre la KB,
   * 3) combinación con contexto operativo (ya armado en fitosanitarioService),
   * 4) llamada al LLM.
   * Por ahora solo demuestra que el contexto operativo SÍ está disponible
   * para cuando conectemos el LLM real.
   */
  async responder(dto: PreguntaDto) {
    const contexto = dto.loteId
      ? await this.fitosanitarioService.obtenerContexto(dto.loteId)
      : null;

    return {
      mensajeRecibido: dto.mensaje,
      contextoOperativo: contexto,
      respuesta:
        'El servicio de chatbot todavía no está conectado a un LLM. Esta es una respuesta de prueba mientras se implementa la Fase 4 (RAG + LLM).',
    };
  }
}