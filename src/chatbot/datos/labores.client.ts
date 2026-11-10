import { Inject, Injectable, Logger } from '@nestjs/common';
import { CONFIG_CHATBOT, ConfigChatbot } from '../chatbot.config';
import { FuenteLabores } from './fuente-datos';
import { LaborPendiente } from './tipos';

/** GET {ERP_URL}/mis-tareas con el token del usuario. Opcional: si el ERP no responde, el chatbot sigue sin labores. */
@Injectable()
export class LaboresErpClient implements FuenteLabores {
  private readonly log = new Logger('ChatbotERP');
  constructor(@Inject(CONFIG_CHATBOT) private readonly cfg: ConfigChatbot) {}

  async pendientes(authHeader: string | undefined) {
    const aviso = 'No se pudo consultar las labores pendientes en el ERP agronómico; la respuesta no las incluye.';
    if (!authHeader || !this.cfg.erpUrl) return { ok: false, labores: [], aviso };
    try {
      const res = await fetch(`${this.cfg.erpUrl}/mis-tareas`, {
        headers: { Authorization: authHeader, Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        this.log.warn(JSON.stringify({ evento: 'erp_mis_tareas', estado: res.status }));
        return { ok: false, labores: [], aviso };
      }
      const raw: any = await res.json();
      const lista: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : [];
      const texto = (x: any) => (typeof x === 'string' ? x : (x?.nombre_tarea ?? x?.nombre ?? x?.nombre_lote ?? x?.codigo_lote ?? null));
      const labores: LaborPendiente[] = lista
        .filter((t) => typeof t?.id === 'number')
        .filter((t) => String(t.app_registro ?? t.tipo?.app_registro ?? 'SANIDAD').toUpperCase() === 'SANIDAD')
        .map((t) => ({
          id: t.id,
          tipo: texto(t.tipo ?? t.tipo_tarea) ?? 'Labor',
          lote: texto(t.lote ?? t.nombre_lote) ?? (t.lote_id != null ? `Lote ${t.lote_id}` : null),
          estado: String(t.estado ?? 'PENDIENTE').toUpperCase(),
          fechaInicio: t.fecha_inicio ?? null,
          observacion: t.observacion ?? null,
        }))
        .filter((t) => t.estado === 'PENDIENTE' || t.estado === 'EN_PROCESO');
      return { ok: true, labores, aviso: null };
    } catch (e) {
      this.log.warn(JSON.stringify({ evento: 'erp_mis_tareas', error: (e as Error).name }));
      return { ok: false, labores: [], aviso };
    }
  }
}
