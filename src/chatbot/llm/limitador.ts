import { estimarTokens } from '../conocimiento/texto';
import { ErrorLlm, PeticionLlm, ProveedorLlm } from './proveedor';

export interface LimitesLlm {
  /** 0 = sin límite. */
  peticionesPorMinuto: number;
  tokensPorMinuto: number;
  peticionesPorDia: number;
}

const MINUTO = 60_000;

/**
 * Limitador de velocidad en memoria para el plan gratuito del proveedor: ventana deslizante de 60 s para peticiones y
 * tokens, tope diario de peticiones (día UTC, como los cupos de Groq) y pausa forzada cuando el proveedor responde 429.
 * Un solo proceso: si algún día hay varias instancias del backend, hay que moverlo a un almacén compartido.
 */
export class Limitador {
  private ventana: { t: number; tokens: number }[] = [];
  private dia = '';
  private usadasHoy = 0;
  private pausaHasta = 0;

  constructor(
    private readonly lim: LimitesLlm,
    private readonly ahora: () => number = Date.now,
    private readonly dormir: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  get activo(): boolean {
    return this.lim.peticionesPorMinuto > 0 || this.lim.tokensPorMinuto > 0 || this.lim.peticionesPorDia > 0;
  }

  /** Peticiones que quedan hoy (Infinity si no hay tope). */
  get restantesHoy(): number {
    this.rotarDia();
    return this.lim.peticionesPorDia > 0 ? Math.max(0, this.lim.peticionesPorDia - this.usadasHoy) : Infinity;
  }

  private rotarDia() {
    const d = new Date(this.ahora()).toISOString().slice(0, 10);
    if (d !== this.dia) {
      this.dia = d;
      this.usadasHoy = 0;
    }
  }

  /** Milisegundos hasta que se pueda enviar una petición de `tokens` tokens (Infinity = tope diario agotado). */
  espera(tokens: number): number {
    const t = this.ahora();
    this.rotarDia();
    if (this.lim.peticionesPorDia > 0 && this.usadasHoy >= this.lim.peticionesPorDia) return Infinity;
    this.ventana = this.ventana.filter((x) => t - x.t < MINUTO);
    let ms = Math.max(0, this.pausaHasta - t);
    if (this.lim.peticionesPorMinuto > 0 && this.ventana.length >= this.lim.peticionesPorMinuto) {
      ms = Math.max(ms, this.ventana[this.ventana.length - this.lim.peticionesPorMinuto].t + MINUTO - t);
    }
    if (this.lim.tokensPorMinuto > 0) {
      // Se libera la ventana desde la más vieja hasta que quepan los tokens nuevos.
      const tope = this.lim.tokensPorMinuto - Math.min(tokens, this.lim.tokensPorMinuto);
      let usados = this.ventana.reduce((s, x) => s + x.tokens, 0);
      for (const x of this.ventana) {
        if (usados <= tope) break;
        usados -= x.tokens;
        ms = Math.max(ms, x.t + MINUTO - t);
      }
    }
    return ms;
  }

  /** Espera su turno (como máximo `esperaMaxima` ms) y lo registra. Si no alcanza, lanza ErrorLlm 'limite'. */
  async turno(tokens: number, esperaMaxima: number): Promise<void> {
    for (;;) {
      const ms = this.espera(tokens);
      if (ms === 0) break;
      if (ms === Infinity) throw new ErrorLlm('Se agotó el cupo diario de peticiones al modelo', 'limite');
      if (ms > esperaMaxima) throw new ErrorLlm(`El cupo por minuto del modelo está lleno (faltan ${Math.ceil(ms / 1000)} s)`, 'limite');
      await this.dormir(ms);
    }
    this.ventana.push({ t: this.ahora(), tokens });
    this.usadasHoy++;
  }

  /** El proveedor respondió 429: no se envía nada hasta que pase `ms`. `diario` = se agotó el cupo del día. */
  pausar(ms: number, diario = false) {
    if (diario) {
      this.rotarDia();
      this.usadasHoy = Math.max(this.usadasHoy, this.lim.peticionesPorDia || Number.MAX_SAFE_INTEGER);
    }
    this.pausaHasta = Math.max(this.pausaHasta, this.ahora() + ms);
  }
}

/** Tokens que cuenta el proveedor para una petición: entrada estimada + salida máxima (acotada). */
export function tokensDePeticion(p: PeticionLlm): number {
  return estimarTokens(p.sistema) + p.mensajes.reduce((s, m) => s + estimarTokens(m.texto), 0) + Math.min(p.maxTokens, 1000);
}

/** Envuelve cualquier proveedor con el limitador. */
export class ProveedorLimitado implements ProveedorLlm {
  constructor(
    private readonly interno: ProveedorLlm,
    readonly limitador: Limitador,
    private readonly esperaMaxima: number,
  ) {}
  get nombre() {
    return this.interno.nombre;
  }
  get modelo() {
    return this.interno.modelo;
  }
  async generar(p: PeticionLlm): Promise<string> {
    await this.limitador.turno(tokensDePeticion(p), this.esperaMaxima);
    try {
      return await this.interno.generar(p);
    } catch (e) {
      if (e instanceof ErrorLlm && e.codigo === 'limite') this.limitador.pausar(e.esperaMs ?? 10_000, e.diario);
      throw e;
    }
  }
}
