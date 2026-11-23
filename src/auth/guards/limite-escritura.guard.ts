import { Injectable } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

/**
 * Límite de peticiones que escriben, por USUARIO (no por IP: en la granja muchos teléfonos salen por la misma Wi-Fi).
 * Va después de SesionGuard, que deja req.user. Generoso a propósito: una sincronización sin conexión puede mandar
 * decenas de registros seguidos; la app trata el 429 como «sin conexión» y reintenta después sin marcar error.
 */
@Injectable()
export class LimiteEscrituraGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    const r = req as { user?: { id?: number }; ip?: string };
    return Promise.resolve(r.user?.id != null ? `u${r.user.id}` : `ip${r.ip}`);
  }
}

/** Escrituras por usuario por minuto: LIMITE_ESCRITURAS_POR_MINUTO (por defecto 120; 0 = sin límite). Se lee al usar. */
export function limiteEscriturasPorMinuto(): number {
  const n = Number(process.env.LIMITE_ESCRITURAS_POR_MINUTO ?? 120);
  return Number.isFinite(n) && n > 0 ? n : Number.MAX_SAFE_INTEGER;
}

/** Decorador para los endpoints que escriben (se usa junto con @UseGuards(..., LimiteEscrituraGuard)). */
export const LimiteEscritura = () =>
  Throttle({
    default: { limit: () => limiteEscriturasPorMinuto(), ttl: 60_000 },
  });
