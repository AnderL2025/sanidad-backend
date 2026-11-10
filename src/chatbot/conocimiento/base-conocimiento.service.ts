import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CONFIG_CHATBOT, ConfigChatbot } from '../chatbot.config';
import { BaseConocimiento, Instantanea } from './base-conocimiento';

/** Base de conocimientos en memoria: se carga al iniciar y se recarga con POST /chatbot/reindexar. */
@Injectable()
export class BaseConocimientoService implements OnModuleInit {
  private readonly log = new Logger('Conocimiento');
  private readonly base: BaseConocimiento;

  constructor(@Inject(CONFIG_CHATBOT) cfg: ConfigChatbot) {
    this.base = new BaseConocimiento(cfg.dirConocimiento, cfg.dirReglas);
  }

  onModuleInit() {
    try {
      this.recargar();
    } catch (e) {
      // El resto del backend sigue funcionando; el chatbot responderá 503 hasta que se corrija.
      this.log.error(`No se pudo cargar la base de conocimientos: ${(e as Error).message}`);
    }
  }

  get kb(): Instantanea {
    return this.base.actual;
  }

  recargar() {
    const t = Date.now();
    const kb = this.base.cargar();
    const resumen = {
      version: kb.version,
      archivos: kb.textos.size,
      reglas: kb.reglas.size,
      fragmentos: kb.fragmentos.length,
      entidades: kb.entidades.length,
      terminos_glosario: kb.glosario.length,
      ajustes: Object.keys(kb.ajustes),
      avisos: kb.avisos,
      ms: Date.now() - t,
    };
    this.log.log(JSON.stringify({ evento: 'kb_cargada', ...resumen }));
    for (const a of kb.avisos) this.log.warn(a);
    return resumen;
  }
}
