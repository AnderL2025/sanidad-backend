import { ErrorLlm } from './proveedor';

/** Espera de los reintentos: retroceso exponencial (1 s, 2 s, 4 s…) con algo de azar, o lo que pida Retry-After. */
export function esperaReintento(intento: number, retryAfterMs: number | null, base = 1000): number {
  if (retryAfterMs != null) return retryAfterMs;
  return base * 2 ** (intento - 1) + Math.floor(Math.random() * 250);
}

/** Retry-After en segundos o fecha HTTP → ms (null si no viene). */
export function leerRetryAfter(valor: string | null, ahora = Date.now()): number | null {
  if (!valor) return null;
  const s = Number(valor);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const f = Date.parse(valor);
  return Number.isFinite(f) ? Math.max(0, f - ahora) : null;
}

/** Mayor espera que se acepta dentro de una misma pregunta; más que eso se devuelve el error (y el limitador pausa). */
const ESPERA_MAXIMA_REINTENTO = 15_000;

export interface OpcionesPost {
  /** Base del retroceso exponencial en ms (en pruebas se usa 1). */
  baseMs?: number;
}

/** POST JSON con timeout y reintentos (429, 5xx y errores de red) con retroceso exponencial y Retry-After. */
export async function postJson(url: string, cuerpo: unknown, headers: Record<string, string>, timeoutMs: number, reintentos: number, op: OpcionesPost = {}): Promise<any> {
  let ultimo: ErrorLlm | null = null;
  let retryAfter: number | null = null;
  for (let intento = 0; intento <= reintentos; intento++) {
    if (intento > 0) await new Promise((r) => setTimeout(r, esperaReintento(intento, retryAfter, op.baseMs)));
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const nombre = (e as Error).name;
      ultimo = nombre === 'TimeoutError' || nombre === 'AbortError'
        ? new ErrorLlm(`El modelo no respondió en ${timeoutMs} ms`, 'timeout', true)
        : new ErrorLlm('No se pudo conectar con el modelo', 'red', true);
      retryAfter = null;
      continue;
    }
    if (res.ok) return res.json();
    retryAfter = leerRetryAfter(res.headers.get('retry-after'));
    // El cuerpo del error puede decir qué cupo se agotó; nunca trae la clave ni la pregunta, y no se registra.
    const detalle = await res.text().catch(() => '');
    const diario = res.status === 429 && /per day|\(TPD\)|\(RPD\)/i.test(detalle);
    const reintentable = (res.status === 429 && !diario) || res.status >= 500;
    const codigo = res.status === 429 ? 'limite' : res.status >= 500 ? 'servidor' : res.status === 401 || res.status === 403 ? 'sin_clave' : 'peticion';
    ultimo = new ErrorLlm(`El modelo respondió ${res.status}${diario ? ' (cupo diario agotado)' : ''}`, codigo, reintentable, retryAfter ?? undefined, diario);
    if (!reintentable || (retryAfter ?? 0) > ESPERA_MAXIMA_REINTENTO) break;
  }
  throw ultimo!;
}
