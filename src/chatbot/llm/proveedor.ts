import { Borrador } from '../orquestacion/borrador';

export interface MensajeLlm {
  rol: 'usuario' | 'asistente';
  texto: string;
}

export interface PeticionLlm {
  sistema: string;
  mensajes: MensajeLlm[];
  /** El borrador estructurado (el modelo "mock" lo usa directamente; los reales lo reciben dentro del último mensaje). */
  borrador: Borrador;
  maxTokens: number;
}

/** Adaptador de modelo de lenguaje. Elegido con LLM_PROVIDER. */
export interface ProveedorLlm {
  readonly nombre: string;
  readonly modelo: string;
  generar(p: PeticionLlm): Promise<string>;
}

/** Error claro del modelo: `reintentable` indica si tiene sentido volver a intentar. */
export class ErrorLlm extends Error {
  constructor(
    message: string,
    readonly codigo: 'sin_clave' | 'timeout' | 'limite' | 'servidor' | 'peticion' | 'rechazo' | 'vacia' | 'red',
    readonly reintentable = false,
    /** Espera pedida por el proveedor (Retry-After), en ms. */
    readonly esperaMs?: number,
    /** true = se agotó el cupo diario del proveedor. */
    readonly diario = false,
  ) {
    super(message);
    this.name = 'ErrorLlm';
  }
}

export const PROVEEDOR_LLM = Symbol('PROVEEDOR_LLM');
