import { ErrorLlm, PeticionLlm, ProveedorLlm } from './proveedor';

/**
 * Disyuntor (circuit breaker) del modelo (Fase 6 del consolidado): si el proveedor falla varias veces seguidas (sin cupo,
 * caído, tiempo agotado, red), se salta el modelo un rato y el orquestador responde al instante con el redactor propio.
 * Pasado el plazo deja pasar UNA petición de prueba; si vuelve a fallar, el plazo se duplica (escalonado, hasta 10 min).
 * Los errores de la petición misma (clave inválida, 400) no abren el disyuntor: no se arreglan esperando.
 */
export class ProveedorConDisyuntor implements ProveedorLlm {
  private fallosSeguidos = 0;
  private abiertoHasta = 0;
  private plazo: number;
  private probando = false;

  constructor(
    private readonly p: ProveedorLlm,
    private readonly umbral = 3,
    private readonly plazoInicialMs = 30_000,
    private readonly plazoMaximoMs = 10 * 60_000,
    private readonly ahora: () => number = Date.now,
  ) {
    this.plazo = plazoInicialMs;
  }

  get nombre() {
    return this.p.nombre;
  }
  get modelo() {
    return this.p.modelo;
  }
  /** Para datos_usados: qué modelo respondió (si el proveedor interno lo informa). */
  get ultimoModelo(): string | null {
    return (this.p as { ultimoModelo?: string | null }).ultimoModelo ?? null;
  }
  get estado(): 'cerrado' | 'abierto' | 'semiabierto' {
    if (this.ahora() < this.abiertoHasta) return 'abierto';
    return this.fallosSeguidos >= this.umbral ? 'semiabierto' : 'cerrado';
  }

  async generar(x: PeticionLlm): Promise<string> {
    const estado = this.estado;
    if (estado === 'abierto' || (estado === 'semiabierto' && this.probando)) {
      throw new ErrorLlm('Modelo en pausa por fallos repetidos (disyuntor abierto)', 'limite', false);
    }
    if (estado === 'semiabierto') this.probando = true;
    try {
      const r = await this.p.generar(x);
      this.fallosSeguidos = 0;
      this.plazo = this.plazoInicialMs;
      return r;
    } catch (e) {
      const cuenta = !(e instanceof ErrorLlm) || ['limite', 'servidor', 'timeout', 'red', 'vacia'].includes(e.codigo);
      if (cuenta) {
        this.fallosSeguidos++;
        if (this.fallosSeguidos >= this.umbral) {
          // Respeta Retry-After si el proveedor lo pidió y es mayor que el plazo.
          const pedido = e instanceof ErrorLlm && e.esperaMs ? e.esperaMs : 0;
          this.abiertoHasta = this.ahora() + Math.max(this.plazo, pedido);
          this.plazo = Math.min(this.plazo * 2, this.plazoMaximoMs);
        }
      }
      throw e;
    } finally {
      this.probando = false;
    }
  }
}
