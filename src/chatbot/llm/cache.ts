import { createHash } from 'crypto';

/**
 * Caché en memoria de respuestas del modelo (LRU con vencimiento). Las preguntas repetidas no gastan cupo.
 * La clave es un hash SHA-256: nunca se guarda ni se registra el texto de la pregunta ni datos del usuario.
 */
export class CacheRespuestas {
  private readonly datos = new Map<string, { texto: string; vence: number }>();
  aciertos = 0;
  fallos = 0;

  constructor(
    private readonly maximo: number,
    private readonly minutos: number,
    private readonly ahora: () => number = Date.now,
  ) {}

  get activa(): boolean {
    return this.maximo > 0;
  }

  get tamano(): number {
    return this.datos.size;
  }

  /** Clave a partir de las piezas que determinan la respuesta (pregunta normalizada, intención, resumen del contexto). */
  static clave(piezas: unknown[]): string {
    return createHash('sha256').update(JSON.stringify(piezas)).digest('hex');
  }

  obtener(clave: string): string | null {
    const e = this.datos.get(clave);
    if (!e || e.vence < this.ahora()) {
      if (e) this.datos.delete(clave);
      this.fallos++;
      return null;
    }
    // Recién usada: pasa al final (LRU).
    this.datos.delete(clave);
    this.datos.set(clave, e);
    this.aciertos++;
    return e.texto;
  }

  /** `minutos`: vida de esta entrada (las respuestas con datos de la BD viven poco); por defecto, la de la caché. */
  guardar(clave: string, texto: string, minutos = this.minutos): void {
    if (!this.activa) return;
    this.datos.delete(clave);
    this.datos.set(clave, { texto, vence: this.ahora() + Math.min(minutos, this.minutos) * 60_000 });
    while (this.datos.size > this.maximo) this.datos.delete(this.datos.keys().next().value!);
  }
}
