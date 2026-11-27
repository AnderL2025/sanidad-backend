import { CacheRespuestas } from './llm/cache';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { CONFIG_CHATBOT, ConfigChatbot } from './chatbot.config';
import { BaseConocimientoService } from './conocimiento/base-conocimiento.service';
import { FUENTE_DATOS, FUENTE_LABORES, FuenteDatos, FuenteLabores } from './datos/fuente-datos';
import { PROVEEDOR_LLM, ProveedorLlm } from './llm/proveedor';
import { Orquestador, RespuestaChatbot } from './orquestacion/orquestador';
import { PreguntaDto } from './dto/pregunta.dto';
import { Aviso, calcularAvisos, Sugerencia, sugerenciasDesdeAvisos } from './orquestacion/panel';
import { createHash } from 'crypto';
import { diaLocal } from './datos/fechas';

@Injectable()
export class ChatbotService {
  private readonly log = new Logger('Chatbot');
  private readonly orq: Orquestador;

  constructor(
    @Inject(CONFIG_CHATBOT) cfg: ConfigChatbot,
    private readonly kb: BaseConocimientoService,
    @Inject(FUENTE_DATOS) private readonly datos: FuenteDatos,
    @Inject(FUENTE_LABORES) private readonly labores: FuenteLabores,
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
        cacheMinutosDatos: cfg.cacheMinutosDatos,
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
    // Reparto justo del modelo: una respuesta del modelo en curso por usuario; las demás de ese usuario, redactor propio.
    const usuario = authHeader ? createHash('sha256').update(authHeader).digest('hex').slice(0, 16) : '-';
    const enCurso = this.enCurso.get(usuario) ?? 0;
    this.enCurso.set(usuario, enCurso + 1);
    try {
      return await this.orq.responder({ mensaje: dto.mensaje, historial: dto.historial, loteId: dto.lote_id, authHeader, sinModelo: enCurso > 0 });
    } finally {
      const n = (this.enCurso.get(usuario) ?? 1) - 1;
      if (n <= 0) this.enCurso.delete(usuario);
      else this.enCurso.set(usuario, n);
    }
  }

  private readonly enCurso = new Map<string, number>();

  /** Caché corta del panel (avisos y sugerencias) por lote y usuario, con una sola consulta para peticiones simultáneas. */
  private readonly panel = new Map<string, { hasta: number; valor: Promise<Aviso[]> }>();
  private static readonly PANEL_MS = 60_000;

  avisos(loteId: number | null, authHeader?: string): Promise<Aviso[]> {
    // La clave no guarda el token: solo un hash (las labores dependen del usuario).
    const usuario = authHeader ? createHash('sha256').update(authHeader).digest('hex').slice(0, 16) : '-';
    // DEF-16: la clave lleva el día de Ecuador: un aviso con «N días» calculado antes de medianoche no se sirve después.
    const hoy = new Date();
    const clave = `${diaLocal(hoy)}|${loteId ?? 'todos'}|${usuario}`;
    const c = this.panel.get(clave);
    if (c && c.hasta > Date.now()) return c.valor;
    const valor = calcularAvisos(this.kb.kb, this.datos, this.labores, loteId, authHeader, hoy).catch((e) => {
      this.panel.delete(clave);
      throw e;
    });
    this.panel.set(clave, { hasta: Date.now() + ChatbotService.PANEL_MS, valor });
    if (this.panel.size > 500) this.panel.delete(this.panel.keys().next().value as string);
    return valor;
  }

  async sugerencias(loteId: number | null, authHeader?: string): Promise<{ sugerencias: Sugerencia[] }> {
    try {
      return { sugerencias: sugerenciasDesdeAvisos(await this.avisos(loteId, authHeader), loteId) };
    } catch (e) {
      this.log.warn(JSON.stringify({ evento: 'chatbot_sugerencias_error', error: (e as Error).name }));
      return { sugerencias: sugerenciasDesdeAvisos([], loteId) };
    }
  }
}
