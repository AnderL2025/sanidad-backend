import { ErrorLlm } from './proveedor';

/** POST JSON con timeout y reintentos (429, 5xx y errores de red) con espera exponencial. */
export async function postJson(url: string, cuerpo: unknown, headers: Record<string, string>, timeoutMs: number, reintentos: number): Promise<any> {
  let ultimo: ErrorLlm | null = null;
  for (let intento = 0; intento <= reintentos; intento++) {
    if (intento > 0) await new Promise((r) => setTimeout(r, 300 * 2 ** (intento - 1)));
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
        : new ErrorLlm(`No se pudo conectar con el modelo: ${(e as Error).message}`, 'red', true);
      continue;
    }
    if (res.ok) return res.json();
    const reintentable = res.status === 429 || res.status >= 500;
    ultimo = new ErrorLlm(`El modelo respondió ${res.status}`, res.status === 429 ? 'limite' : res.status >= 500 ? 'servidor' : 'peticion', reintentable);
    if (!reintentable) break;
  }
  throw ultimo!;
}
