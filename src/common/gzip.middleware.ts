import { gzipSync } from 'zlib';

/**
 * Compresión gzip de las respuestas JSON (Fase 6 del chatbot), con `zlib` de Node: sin dependencias nuevas.
 * Solo si el cliente acepta gzip y el cuerpo pasa de 1 KB (los cuerpos chicos no ganan nada).
 */
export function gzipJson(req: any, res: any, next: () => void) {
  const acepta = /\bgzip\b/.test(String(req.headers?.['accept-encoding'] ?? ''));
  if (!acepta) return next();
  const enviar = res.send.bind(res);
  res.send = (cuerpo: unknown) => {
    const tipo = String(res.getHeader?.('Content-Type') ?? '');
    if (typeof cuerpo === 'string' && cuerpo.length > 1024 && /json/.test(tipo) && !res.getHeader?.('Content-Encoding')) {
      const z = gzipSync(Buffer.from(cuerpo, 'utf8'));
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.removeHeader?.('Content-Length');
      return enviar(z);
    }
    return enviar(cuerpo);
  };
  next();
}
