import { ConfigService } from '@nestjs/config';
import { isAbsolute, join } from 'path';

export type NombreProveedor = 'mock' | 'anthropic' | 'openai-compatible' | 'ollama';

/** Configuración del chatbot ya validada por Joi (src/config/env.validation.ts). */
export interface ConfigChatbot {
  proveedor: NombreProveedor;
  apiKey: string;
  modelo: string;
  urlBase: string;
  timeoutMs: number;
  reintentos: number;
  maxTokensRespuesta: number;
  presupuestoTokens: number;
  dirConocimiento: string;
  dirReglas: string;
  limitePorMinuto: number;
  historialMaxTurnos: number;
  erpUrl: string;
}

export const CONFIG_CHATBOT = Symbol('CONFIG_CHATBOT');

const MODELO_POR_DEFECTO: Record<NombreProveedor, string> = {
  mock: 'mock',
  anthropic: 'claude-sonnet-5-5',
  'openai-compatible': 'gpt-4o-mini',
  ollama: 'llama3.1',
};

const URL_POR_DEFECTO: Record<NombreProveedor, string> = {
  mock: '',
  anthropic: 'https://api.anthropic.com',
  'openai-compatible': 'https://api.openai.com/v1',
  ollama: 'http://localhost:11434',
};

function ruta(valor: string | undefined, porDefecto: string): string {
  const v = valor?.trim() || porDefecto;
  return isAbsolute(v) ? v : join(process.cwd(), v);
}

export function leerConfigChatbot(c: ConfigService): ConfigChatbot {
  const proveedor = (c.get<string>('LLM_PROVIDER') || 'mock') as NombreProveedor;
  const num = (k: string, d: number) => Number(c.get(k) ?? d);
  return {
    proveedor,
    apiKey: c.get<string>('LLM_API_KEY') ?? '',
    modelo: c.get<string>('LLM_MODEL') || MODELO_POR_DEFECTO[proveedor],
    urlBase: (c.get<string>('LLM_BASE_URL') || URL_POR_DEFECTO[proveedor]).replace(/\/+$/, ''),
    timeoutMs: num('LLM_TIMEOUT_MS', 30000),
    reintentos: num('LLM_REINTENTOS', 2),
    maxTokensRespuesta: num('LLM_MAX_TOKENS_RESPUESTA', 900),
    presupuestoTokens: num('CHATBOT_PRESUPUESTO_TOKENS', 14000),
    dirConocimiento: ruta(c.get<string>('CHATBOT_DIR_CONOCIMIENTO'), 'conocimiento'),
    dirReglas: ruta(c.get<string>('CHATBOT_DIR_REGLAS'), 'reglas'),
    limitePorMinuto: num('CHATBOT_LIMITE_POR_MINUTO', 20),
    historialMaxTurnos: num('CHATBOT_HISTORIAL_MAX_TURNOS', 8),
    erpUrl: (c.get<string>('ERP_URL') ?? '').replace(/\/+$/, ''),
  };
}
