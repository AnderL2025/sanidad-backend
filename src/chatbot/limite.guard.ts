import { CanActivate, ExecutionContext, HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CONFIG_CHATBOT, ConfigChatbot } from './chatbot.config';

/** Límite de preguntas por usuario por minuto (ventana deslizante en memoria). Va después de SesionGuard. */
@Injectable()
export class LimiteChatbotGuard implements CanActivate {
  private readonly ventanas = new Map<number, number[]>();
  constructor(@Inject(CONFIG_CHATBOT) private readonly cfg: ConfigChatbot) {}

  private global: number[] = [];

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const id: number = req.user?.id ?? -1;
    const ahora = Date.now();
    const desde = ahora - 60_000;
    // Límite global (todos los usuarios): protege el servidor y la BD ante muchos usuarios a la vez.
    this.global = this.global.filter((t) => t > desde);
    if (this.cfg.limiteGlobalPorMinuto > 0 && this.global.length >= this.cfg.limiteGlobalPorMinuto) {
      ctx.switchToHttp().getResponse().setHeader?.('Retry-After', '10');
      throw new HttpException('Anona está atendiendo a muchas personas en este momento. Intenta de nuevo en unos segundos.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const lista = (this.ventanas.get(id) ?? []).filter((t) => t > desde);
    if (lista.length >= this.cfg.limitePorMinuto) {
      const espera = Math.ceil((lista[0] + 60_000 - ahora) / 1000);
      ctx.switchToHttp().getResponse().setHeader?.('Retry-After', String(espera));
      throw new HttpException(`Demasiadas preguntas seguidas. Intente de nuevo en ${espera} segundos.`, HttpStatus.TOO_MANY_REQUESTS);
    }
    lista.push(ahora);
    this.global.push(ahora);
    this.ventanas.set(id, lista);
    if (this.ventanas.size > 5000) for (const [k, v] of this.ventanas) if (!v.some((t) => t > desde)) this.ventanas.delete(k);
    return true;
  }
}
