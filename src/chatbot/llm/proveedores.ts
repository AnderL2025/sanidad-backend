import Anthropic from '@anthropic-ai/sdk';
import { ConfigChatbot } from '../chatbot.config';
import { textoBase } from '../orquestacion/borrador';
import { PERFILES } from '../chatbot.config';
import { ProveedorCadena } from './cadena';
import { Limitador, ProveedorLimitado } from './limitador';
import { postJson } from './http';
import { ErrorLlm, PeticionLlm, ProveedorLlm } from './proveedor';

/** Modelo de pruebas: devuelve el borrador del sistema tal cual. Permite probar todo sin clave de API. */
export class ProveedorMock implements ProveedorLlm {
  readonly nombre = 'mock';
  readonly modelo = 'mock';
  async generar(p: PeticionLlm): Promise<string> {
    return textoBase(p.borrador);
  }
}

/** Anthropic con el SDK oficial (reintentos y timeout del SDK). */
export class ProveedorAnthropic implements ProveedorLlm {
  readonly nombre = 'anthropic';
  private readonly cliente: Anthropic;
  constructor(private readonly cfg: ConfigChatbot) {
    if (!cfg.apiKey) throw new ErrorLlm('Falta LLM_API_KEY para el proveedor anthropic', 'sin_clave');
    this.cliente = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.urlBase || undefined, timeout: cfg.timeoutMs, maxRetries: cfg.reintentos });
  }
  get modelo() {
    return this.cfg.modelo;
  }
  async generar(p: PeticionLlm): Promise<string> {
    try {
      const r = await this.cliente.beta.messages.create({
        model: this.cfg.modelo,
        max_tokens: p.maxTokens,
        // Si el modelo declina, el API reintenta en un modelo de respaldo dentro de la misma llamada.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        // Chat de consulta: esfuerzo bajo (el pensamiento no se puede desactivar en este modelo).
        output_config: { effort: 'low' },
        // Las reglas son estables: se cachean entre preguntas.
        system: [{ type: 'text', text: p.sistema, cache_control: { type: 'ephemeral' } }],
        messages: p.mensajes.map((m) => ({ role: m.rol === 'usuario' ? 'user' : 'assistant', content: m.texto })),
      } as any);
      if (r.stop_reason === 'refusal') throw new ErrorLlm('El modelo declinó responder', 'rechazo');
      const texto = r.content.flatMap((b: any) => (b.type === 'text' ? [b.text] : [])).join('').trim();
      if (!texto) throw new ErrorLlm('El modelo devolvió una respuesta vacía', 'vacia', true);
      return texto;
    } catch (e) {
      if (e instanceof ErrorLlm) throw e;
      if (e instanceof Anthropic.RateLimitError) throw new ErrorLlm('Límite de peticiones del modelo', 'limite', true);
      if (e instanceof Anthropic.APIConnectionTimeoutError) throw new ErrorLlm(`El modelo no respondió en ${this.cfg.timeoutMs} ms`, 'timeout', true);
      if (e instanceof Anthropic.APIConnectionError) throw new ErrorLlm('No se pudo conectar con el modelo', 'red', true);
      if (e instanceof Anthropic.AuthenticationError) throw new ErrorLlm('LLM_API_KEY inválida', 'sin_clave');
      if (e instanceof Anthropic.APIError) throw new ErrorLlm(`El modelo respondió ${e.status}`, (e.status ?? 0) >= 500 ? 'servidor' : 'peticion', (e.status ?? 0) >= 500);
      throw new ErrorLlm((e as Error).message, 'red');
    }
  }
}

/** Cuerpo de /chat/completions. Solo viaja el mensaje de sistema (reglas) y los mensajes ya armados por prompt.ts. */
export function cuerpoOpenAi(cfg: ConfigChatbot, p: PeticionLlm): Record<string, unknown> {
  const cuerpo: Record<string, unknown> = {
    model: cfg.modelo,
    max_tokens: p.maxTokens,
    temperature: 0.3,
    messages: [{ role: 'system', content: p.sistema }, ...p.mensajes.map((m) => ({ role: m.rol === 'usuario' ? 'user' : 'assistant', content: m.texto }))],
  };
  // Modelos con razonamiento (gpt-oss): esfuerzo bajo para responder rápido y gastar menos cupo.
  if (cfg.llmRazonamiento) cuerpo.reasoning_effort = cfg.llmRazonamiento;
  // Groq: no devolver el razonamiento, solo la respuesta.
  if (cfg.llmRazonamiento && /api\.groq\.com/i.test(cfg.urlBase)) cuerpo.include_reasoning = false;
  // qwen3 en Groq: que no devuelva su razonamiento (<think>…</think>) dentro de la respuesta.
  if (/qwen3/i.test(cfg.modelo) && /api\.groq\.com/i.test(cfg.urlBase)) cuerpo.reasoning_format = 'hidden';
  return cuerpo;
}

/** Cualquier servidor con /chat/completions (Groq, Cerebras, vLLM, LM Studio, OpenAI…). */
export class ProveedorOpenAiCompatible implements ProveedorLlm {
  readonly nombre: string;
  constructor(private readonly cfg: ConfigChatbot) {
    this.nombre = cfg.proveedor === 'groq' || cfg.proveedor === 'cerebras' ? cfg.proveedor : /api\.groq\.com/i.test(cfg.urlBase) ? 'groq' : 'openai-compatible';
    if ((cfg.proveedor === 'groq' || cfg.proveedor === 'cerebras') && !cfg.apiKey) throw new ErrorLlm(`Falta LLM_API_KEY para el proveedor ${cfg.proveedor}`, 'sin_clave');
  }
  get modelo() {
    return this.cfg.modelo;
  }
  async generar(p: PeticionLlm): Promise<string> {
    const r = await postJson(
      `${this.cfg.urlBase}/chat/completions`,
      cuerpoOpenAi(this.cfg, p),
      this.cfg.apiKey ? { authorization: `Bearer ${this.cfg.apiKey}` } : {},
      this.cfg.timeoutMs,
      this.cfg.reintentos,
    );
    const texto = String(r?.choices?.[0]?.message?.content ?? '').trim();
    if (!texto) throw new ErrorLlm('El modelo devolvió una respuesta vacía', 'vacia', true);
    return texto;
  }
}

/** Ollama local (/api/chat). */
export class ProveedorOllama implements ProveedorLlm {
  readonly nombre = 'ollama';
  constructor(private readonly cfg: ConfigChatbot) {}
  get modelo() {
    return this.cfg.modelo;
  }
  async generar(p: PeticionLlm): Promise<string> {
    const r = await postJson(
      `${this.cfg.urlBase}/api/chat`,
      {
        model: this.cfg.modelo,
        stream: false,
        options: { temperature: 0.2, num_predict: p.maxTokens },
        messages: [{ role: 'system', content: p.sistema }, ...p.mensajes.map((m) => ({ role: m.rol === 'usuario' ? 'user' : 'assistant', content: m.texto }))],
      },
      {},
      this.cfg.timeoutMs,
      this.cfg.reintentos,
    );
    const texto = String(r?.message?.content ?? '').trim();
    if (!texto) throw new ErrorLlm('El modelo devolvió una respuesta vacía', 'vacia', true);
    return texto;
  }
}

export function crearProveedor(cfg: ConfigChatbot): ProveedorLlm {
  switch (cfg.proveedor) {
    case 'anthropic':
      return new ProveedorAnthropic(cfg);
    case 'openai-compatible':
    case 'groq':
    case 'cerebras':
      return new ProveedorOpenAiCompatible(cfg);
    case 'ollama':
      return new ProveedorOllama(cfg);
    default:
      return new ProveedorMock();
  }
}

/** Proveedor real envuelto con el limitador de su plan (si tiene límites); el mock va sin limitador. */
export function crearProveedorLimitado(cfg: ConfigChatbot): ProveedorLlm {
  const limitado = (c: ConfigChatbot): ProveedorLlm => {
    const p = crearProveedor(c);
    if (p.nombre === 'mock') return p;
    const lim = new Limitador({ peticionesPorMinuto: c.llmPeticionesPorMinuto, tokensPorMinuto: c.llmTokensPorMinuto, peticionesPorDia: c.llmPeticionesPorDia });
    return lim.activo ? new ProveedorLimitado(p, lim, c.llmEsperaMaximaMs) : p;
  };
  const principal = limitado(cfg);
  if (principal.nombre === 'mock') return principal;
  // Respaldo: otros modelos del mismo proveedor (cupo propio cada uno) y, si hay clave, Cerebras.
  const eslabones = [principal];
  for (const m of cfg.llmModelosRespaldo ?? []) {
    if (m === cfg.modelo) continue;
    eslabones.push(limitado({ ...cfg, modelo: m, llmRazonamiento: /gpt-oss/i.test(m) ? 'low' : '' }));
  }
  if (cfg.cerebrasApiKey) {
    const p = PERFILES.cerebras;
    eslabones.push(
      limitado({
        ...cfg, proveedor: 'cerebras', apiKey: cfg.cerebrasApiKey, modelo: p.modelo, urlBase: p.url, llmRazonamiento: 'low',
        llmPeticionesPorMinuto: p.peticionesPorMinuto, llmTokensPorMinuto: p.tokensPorMinuto, llmPeticionesPorDia: p.peticionesPorDia,
      }),
    );
  }
  return eslabones.length > 1 ? new ProveedorCadena(eslabones) : principal;
}
