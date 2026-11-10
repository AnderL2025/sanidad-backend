import { Fragmento } from './divisor';
import { cubre } from './lexico';
import { distancia, tokens, toleranciaPara } from './texto';

export interface ResultadoBusqueda {
  fragmento: Fragmento;
  puntaje: number;
}

export interface OpcionesBusqueda {
  limite?: number;
  categorias?: string[];
  /** Nombres de entidad (Fragmento.entidad) que suben de puesto. */
  entidades?: string[];
  /** Puntaje mínimo para devolver un resultado. */
  minimo?: number;
}

/**
 * Recuperación de fragmentos. Hoy es léxica (BM25) en memoria; se puede cambiar por una base vectorial
 * implementando esta misma interfaz sin tocar el resto del chatbot.
 */
export interface Recuperador {
  indexar(fragmentos: Fragmento[], sinonimos: string[][]): void;
  buscar(consulta: string, op?: OpcionesBusqueda): ResultadoBusqueda[];
  /** Términos de la consulta que no aparecen en ningún fragmento (ni con errores de escritura). */
  terminosDesconocidos(consulta: string): string[];
}

export const RECUPERADOR = Symbol('RECUPERADOR');

interface Doc {
  f: Fragmento;
  tf: Map<string, number>;
  largo: number;
}

/** BM25 sin tildes ni mayúsculas, con sinónimos (glosario y comprensión) y tolerancia a errores de escritura. */
export class Bm25Recuperador implements Recuperador {
  private docs: Doc[] = [];
  private df = new Map<string, number>();
  private promedio = 1;
  private sinonimos: string[][] = [];
  private cacheVecino = new Map<string, string | null>();

  constructor(private readonly k1 = 1.2, private readonly b = 0.75) {}

  indexar(fragmentos: Fragmento[], sinonimos: string[][]): void {
    this.docs = fragmentos.map((f) => {
      const toks = [
        ...tokens(f.bloque),
        ...tokens(f.entidad ?? ''),
        ...tokens(f.entidad ?? ''), // el nombre de la ficha pesa doble
        ...tokens(f.palabrasClave.join(' ')),
        ...tokens(f.texto),
      ];
      const tf = new Map<string, number>();
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      return { f, tf, largo: toks.length };
    });
    this.df = new Map();
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.promedio = this.docs.reduce((s, d) => s + d.largo, 0) / Math.max(this.docs.length, 1);
    this.sinonimos = sinonimos.filter((g) => g.length > 1);
    this.cacheVecino.clear();
  }

  /** Palabra del índice más parecida (para "antracnossis", "alternria"…). */
  private vecino(t: string): string | null {
    if (this.df.has(t)) return t;
    if (this.cacheVecino.has(t)) return this.cacheVecino.get(t)!;
    const tol = toleranciaPara(t);
    let mejor: string | null = null;
    let mejorD = tol + 1;
    if (tol > 0) {
      for (const v of this.df.keys()) {
        const d = distancia(t, v, tol);
        if (d < mejorD || (d === mejorD && mejor && (this.df.get(v) ?? 0) > (this.df.get(mejor) ?? 0))) {
          mejor = v;
          mejorD = d;
        }
      }
    }
    if (mejorD > tol) mejor = null;
    this.cacheVecino.set(t, mejor);
    return mejor;
  }

  /** Palabras de la consulta + las de sus sinónimos. */
  private expandir(consulta: string): { t: string; peso: number }[] {
    const base = tokens(consulta);
    const out = new Map<string, number>();
    for (const t of base) {
      const v = this.vecino(t);
      if (v) out.set(v, 1);
    }
    for (const grupo of this.sinonimos) {
      if (!grupo.some((frase) => cubre(base, frase))) continue;
      for (const frase of grupo) for (const t of tokens(frase)) if (this.df.has(t) && !out.has(t)) out.set(t, 0.6);
    }
    return [...out].map(([t, peso]) => ({ t, peso }));
  }

  buscar(consulta: string, op: OpcionesBusqueda = {}): ResultadoBusqueda[] {
    const q = this.expandir(consulta);
    if (!q.length) return [];
    const N = this.docs.length;
    const entidades = new Set(op.entidades ?? []);
    const res: ResultadoBusqueda[] = [];
    for (const d of this.docs) {
      if (op.categorias && !op.categorias.includes(d.f.categoria)) continue;
      let s = 0;
      for (const { t, peso } of q) {
        const f = d.tf.get(t);
        if (!f) continue;
        const n = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        s += peso * idf * ((f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + (this.b * d.largo) / this.promedio)));
      }
      if (s > 0 && d.f.entidad && entidades.has(d.f.entidad)) s *= 2;
      if (s > (op.minimo ?? 0)) res.push({ fragmento: d.f, puntaje: Math.round(s * 1000) / 1000 });
    }
    return res.sort((a, b) => b.puntaje - a.puntaje).slice(0, op.limite ?? 6);
  }

  terminosDesconocidos(consulta: string): string[] {
    return tokens(consulta).filter((t) => !/^\d/.test(t) && !this.vecino(t));
  }
}
