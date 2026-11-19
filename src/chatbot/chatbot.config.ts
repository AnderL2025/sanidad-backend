import { ConfigService } from '@nestjs/config';
import { isAbsolute, join } from 'path';

/** `groq` y `cerebras` son atajos de `openai-compatible` con su URL, modelo y límites del plan gratuito. */
export type NombreProveedor = 'mock' | 'anthropic' | 'openai-compatible' | 'ollama' | 'groq' | 'cerebras';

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
  /** Preguntas por minuto entre todos los usuarios (protege el servidor y la BD). */
  limiteGlobalPorMinuto: number;
  historialMaxTurnos: number;
  erpUrl: string;
  /** Límites del proveedor (0 = sin límite). Los aplica el limitador antes de llamar al modelo. */
  llmPeticionesPorMinuto: number;
  llmTokensPorMinuto: number;
  llmPeticionesPorDia: number;
  /** Cuánto puede esperar una pregunta su turno; si se pasa, responde el borrador del sistema. */
  llmEsperaMaximaMs: number;
  /** Esfuerzo de razonamiento para modelos que lo admiten (gpt-oss): low | medium | high | '' (no se envía). */
  llmRazonamiento: string;
  /** Modelos de respaldo del mismo proveedor, en orden (cada uno con su propio cupo). */
  llmModelosRespaldo: string[];
  /** Segunda clave opcional (Cerebras): último respaldo antes del redactor del sistema. */
  cerebrasApiKey: string;
  /** Caché de respuestas del modelo (0 = sin caché). */
  cacheMaximo: number;
  cacheMinutos: number;
  /** Vida en caché de las respuestas con datos de la BD (por defecto 30 min). */
  cacheMinutosDatos: number;
}

export const CONFIG_CHATBOT = Symbol('CONFIG_CHATBOT');

/** Valores por defecto de cada proveedor. Todos se pueden cambiar en el .env. */
interface Perfil {
  modelo: string;
  url: string;
  peticionesPorMinuto: number;
  tokensPorMinuto: number;
  peticionesPorDia: number;
  presupuestoTokens: number;
  maxTokensRespuesta: number;
  /** Modelos de respaldo por defecto (mismo proveedor, cupo propio). */
  respaldo?: string[];
}

const SIN_LIMITE = { peticionesPorMinuto: 0, tokensPorMinuto: 0, peticionesPorDia: 0, presupuestoTokens: 30000, maxTokensRespuesta: 8000 };

/**
 * Groq (plan gratuito, verificado el 13/11/2026 con GET /models y las cabeceras x-ratelimit-*): openai/gpt-oss-120b,
 * 1000 peticiones por día y 8000 tokens por minuto; máximo 30 peticiones por minuto. Cada pregunta debe caber holgada en
 * los 8000 tokens por minuto, por eso el presupuesto por pregunta es de 6000 tokens (entrada + salida).
 * Cerebras: misma idea; verificar modelo y límites en su consola antes de usarlo.
 */
export const PERFILES: Record<NombreProveedor, Perfil> = {
  mock: { modelo: 'mock', url: '', ...SIN_LIMITE },
  anthropic: { modelo: 'claude-opus-5-5', url: 'https://api.anthropic.com', ...SIN_LIMITE },
  'openai-compatible': { modelo: 'gpt-4o-mini', url: 'https://api.openai.com/v1', ...SIN_LIMITE },
  ollama: { modelo: 'llama3.1', url: 'http://localhost:11434', ...SIN_LIMITE },
  groq: { modelo: 'openai/gpt-oss-120b', url: 'https://api.groq.com/openai/v1', peticionesPorMinuto: 30, tokensPorMinuto: 8000, peticionesPorDia: 1000, presupuestoTokens: 6000, maxTokensRespuesta: 1200, respaldo: ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b'] },
  cerebras: { modelo: 'gpt-oss-120b', url: 'https://api.cerebras.ai/v1', peticionesPorMinuto: 30, tokensPorMinuto: 60000, peticionesPorDia: 14400, presupuestoTokens: 6000, maxTokensRespuesta: 1200 },
};

/** Perfil efectivo: si `openai-compatible` apunta a Groq o Cerebras, se usan sus límites. */
export function perfilDe(proveedor: NombreProveedor, urlBase: string): Perfil {
  if (proveedor === 'openai-compatible') {
    if (/api\.groq\.com/i.test(urlBase)) return PERFILES.groq;
    if (/api\.cerebras\.ai/i.test(urlBase)) return PERFILES.cerebras;
  }
  return PERFILES[proveedor] ?? PERFILES.mock;
}

function ruta(valor: string | undefined, porDefecto: string): string {
  const v = valor?.trim() || porDefecto;
  return isAbsolute(v) ? v : join(process.cwd(), v);
}

/** Lee la configuración desde cualquier fuente de variables (ConfigService en Nest, process.env en los scripts). */
export function configDesde(get: (k: string) => string | undefined): ConfigChatbot {
  const proveedor = (get('LLM_PROVIDER') || 'mock') as NombreProveedor;
  const urlBase = (get('LLM_BASE_URL') || PERFILES[proveedor]?.url || '').replace(/\/+$/, '');
  const perfil = perfilDe(proveedor, urlBase);
  const num = (k: string, d: number) => {
    const v = get(k);
    return v == null || String(v).trim() === '' ? d : Number(v);
  };
  const modelo = get('LLM_MODEL') || (proveedor === 'openai-compatible' && perfil !== PERFILES['openai-compatible'] ? perfil.modelo : PERFILES[proveedor]?.modelo) || 'mock';
  return {
    proveedor,
    apiKey: get('LLM_API_KEY') ?? '',
    modelo,
    urlBase,
    // Fase 6 del consolidado: tope de 12 s por llamada al modelo; si no responde, el redactor propio.
    timeoutMs: num('LLM_TIMEOUT_MS', 12000),
    reintentos: num('LLM_REINTENTOS', 2),
    maxTokensRespuesta: num('LLM_MAX_TOKENS_RESPUESTA', perfil.maxTokensRespuesta),
    presupuestoTokens: num('CHATBOT_PRESUPUESTO_TOKENS', perfil.presupuestoTokens),
    dirConocimiento: ruta(get('CHATBOT_DIR_CONOCIMIENTO'), 'conocimiento'),
    dirReglas: ruta(get('CHATBOT_DIR_REGLAS'), 'reglas'),
    limitePorMinuto: num('CHATBOT_LIMITE_POR_MINUTO', 20),
    limiteGlobalPorMinuto: num('CHATBOT_LIMITE_GLOBAL_POR_MINUTO', 600),
    historialMaxTurnos: num('CHATBOT_HISTORIAL_MAX_TURNOS', 8),
    erpUrl: (get('ERP_URL') ?? '').replace(/\/+$/, ''),
    llmPeticionesPorMinuto: num('LLM_PETICIONES_POR_MINUTO', perfil.peticionesPorMinuto),
    llmTokensPorMinuto: num('LLM_TOKENS_POR_MINUTO', perfil.tokensPorMinuto),
    llmPeticionesPorDia: num('LLM_PETICIONES_POR_DIA', perfil.peticionesPorDia),
    // Cola corta: quien no cabe en el cupo por minuto recibe la respuesta del redactor propio al instante.
    llmEsperaMaximaMs: num('LLM_ESPERA_MAXIMA_MS', 3000),
    llmRazonamiento: get('LLM_RAZONAMIENTO') ?? (/gpt-oss/i.test(modelo) ? 'low' : ''),
    // Vacío = los del perfil (Groq: gpt-oss-20b y qwen3.8-27b, verificados el 14/11/2026); "ninguno" = sin respaldo.
    llmModelosRespaldo: (() => {
      const v = get('LLM_MODELOS_RESPALDO');
      if (v == null || v.trim() === '') return perfil.respaldo ?? [];
      return v.trim().toLowerCase() === 'ninguno' ? [] : v.split(',').map((x) => x.trim()).filter(Boolean);
    })(),
    cerebrasApiKey: get('CEREBRAS_API_KEY') ?? '',
    cacheMaximo: num('CHATBOT_CACHE_MAXIMO', 300),
    cacheMinutos: num('CHATBOT_CACHE_MINUTOS', 720),
    cacheMinutosDatos: num('CHATBOT_CACHE_MINUTOS_DATOS', 30),
  };
}

export function leerConfigChatbot(c: ConfigService): ConfigChatbot {
  return configDesde((k) => {
    const v = c.get<string | number>(k);
    return v == null ? undefined : String(v);
  });
}
