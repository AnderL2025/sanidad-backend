import type { TipoFito } from '../entities/fito.entities';

/** Texto en minúsculas, sin acentos y con guiones: sirve de código y para comparar nombres. */
export const slug = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export interface FichaExistente {
  id: number;
  tipo: TipoFito;
  codigo: string;
  nombreComun: string;
}

export interface Semilla {
  id: string;
  nombreComun: string;
  productosAsociados: string[];
}

/** Índice de lo que ya está en la tabla, activo o no: una ficha inactiva no se vuelve a crear ni se reactiva. */
export class IndiceFichas {
  private readonly ids = new Map<string, number>();

  constructor(fichas: FichaExistente[]) {
    fichas.forEach((f) => this.agregar(f));
  }

  agregar(f: FichaExistente) {
    this.ids.set(`${f.tipo}:c:${slug(f.codigo)}`, f.id);
    this.ids.set(`${f.tipo}:n:${slug(f.nombreComun)}`, f.id);
  }

  /** La tabla puede traer otro formato de código (ANTRACNOSIS, PERFORADOR): también se compara el nombre. */
  buscar(tipo: TipoFito, codigo: string, nombre: string): number | undefined {
    return this.ids.get(`${tipo}:c:${slug(codigo)}`) ?? this.ids.get(`${tipo}:n:${slug(nombre)}`);
  }
}

/** Semillas que aún no están en la tabla. */
export const faltantes = <T extends Semilla>(tipo: TipoFito, semillas: T[], indice: IndiceFichas): T[] =>
  semillas.filter((s) => indice.buscar(tipo, s.id, s.nombreComun) === undefined);

export interface TratamientoNuevo {
  nombre: string;
  codigo: string;
  relacionados: number[];
}

/** Tratamientos que faltan, con los ids de sus enfermedades y plagas. Los que ya existen no se tocan. */
export function tratamientosFaltantes(
  grupos: { tipo: TipoFito; semillas: Semilla[] }[],
  indice: IndiceFichas,
): TratamientoNuevo[] {
  const nuevos = new Map<string, TratamientoNuevo>();
  for (const { tipo, semillas } of grupos) {
    for (const s of semillas) {
      const id = indice.buscar(tipo, s.id, s.nombreComun);
      if (id === undefined) continue;
      for (const nombre of s.productosAsociados) {
        const codigo = slug(nombre);
        if (indice.buscar('TRATAMIENTO', codigo, nombre) !== undefined) continue;
        const t = nuevos.get(codigo) ?? { nombre, codigo, relacionados: [] };
        if (!t.relacionados.includes(id)) t.relacionados.push(id);
        nuevos.set(codigo, t);
      }
    }
  }
  return [...nuevos.values()];
}
