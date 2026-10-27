import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Lectura de datos que son del ERP agronómico (tareas). Sanidad nunca los escribe aquí. */
@Injectable()
export class ErpClient {
  private readonly log = new Logger('ERP');
  constructor(private readonly config: ConfigService) {}

  /** GET {ERP_URL}/tareas/:id con la sesión del usuario. null = no existe / sin acceso. */
  async obtenerTarea(id: number, authHeader: string): Promise<any | null> {
    const base = this.config.get<string>('ERP_URL')!.replace(/\/+$/, '');
    let res: Response;
    try {
      res = await fetch(`${base}/tareas/${id}`, {
        headers: { Authorization: authHeader, Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
    } catch (e) {
      this.log.error(`ERP no responde (${base}): ${(e as Error).message}`);
      throw new ServiceUnavailableException('El ERP agronómico no responde; no se pudo comprobar la tarea');
    }
    if (res.status === 404 || res.status === 403) return null;
    if (!res.ok) {
      this.log.error(`GET /tareas/${id} respondió ${res.status}`);
      throw new ServiceUnavailableException('El ERP agronómico no está disponible');
    }
    return res.json();
  }
}
