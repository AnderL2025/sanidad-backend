import { ErrorLlm, PeticionLlm, ProveedorLlm } from './proveedor';

/**
 * Cadena de modelos de respaldo: si el primero se queda sin cupo (429), no responde o fue retirado (404), se prueba el
 * siguiente. Cada eslabón trae su propio limitador (en Groq los cupos son por modelo). Si todos fallan, se lanza el
 * último error y el orquestador responde con el redactor del sistema.
 */
export class ProveedorCadena implements ProveedorLlm {
  /** Modelo que respondió la última petición (para datos_usados y el registro). */
  ultimoModelo: string | null = null;

  constructor(private readonly eslabones: ProveedorLlm[]) {
    if (!eslabones.length) throw new Error('La cadena de modelos está vacía');
  }

  get nombre() {
    return this.eslabones[0].nombre;
  }
  get modelo() {
    return this.eslabones.map((e) => e.modelo).join(' → ');
  }

  static saltable(e: unknown): boolean {
    if (!(e instanceof ErrorLlm)) return false;
    return ['limite', 'servidor', 'timeout', 'red', 'vacia'].includes(e.codigo) || (e.codigo === 'peticion' && /404/.test(e.message));
  }

  async generar(p: PeticionLlm): Promise<string> {
    let ultimo: unknown = null;
    for (const e of this.eslabones) {
      try {
        const r = await e.generar(p);
        this.ultimoModelo = `${e.nombre}:${e.modelo}`;
        return r;
      } catch (err) {
        ultimo = err;
        if (!ProveedorCadena.saltable(err)) throw err;
      }
    }
    this.ultimoModelo = null;
    throw ultimo;
  }
}
