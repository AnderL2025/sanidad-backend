import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { dividir, Fragmento } from './divisor';
import { EntidadKb, entidadesDesde, glosarioDesde, TerminoGlosario } from './lexico';
import { Bm25Recuperador, Recuperador } from './recuperador';
import { normalizar } from './texto';
import { configurarFrasesInternas } from '../orquestacion/kb-consultas';

export interface RangoCitado {
  min: number;
  max: number;
  cita: string;
}

export interface VariableSensor {
  nombre: string;
  unidad: string;
  /** rango: ideal de la guía + rango configurado en el sensor; solo_rango_configurado: la guía no tiene rango. */
  modelo?: 'rango' | 'solo_rango_configurado';
  sin_rango_validado?: boolean;
  /** Se muestra el valor sin interpretarlo (pH sin rango validado, luminosidad). */
  no_interpretar?: boolean;
  /** El módulo de sensores ya no trabaja esta variable. */
  no_se_trabaja?: boolean;
  cita?: string;
  rango_recomendado?: RangoCitado;
  rango_habitual?: RangoCitado;
  tolerancia_tendencia?: number;
  categorias?: Record<string, string | number>;
}

export interface RangosSensores {
  fuente: string;
  horas_vigencia_lectura: number;
  dias_analisis?: number;
  variables: Record<string, VariableSensor>;
  /** Lo que la gente pregunta y los sensores no miden ("humedad relativa" → "humedad relativa del aire"). */
  no_medidas?: Record<string, string>;
}

export interface IntervaloGuia {
  producto: string;
  alias: string[];
  intervalo_dias: number | null;
  reinspeccion_dias: number | null;
  cita: string;
}

export interface Instantanea {
  version: number;
  cargadoEn: Date;
  fragmentos: Fragmento[];
  reglas: Map<string, string>;
  textos: Map<string, string>;
  glosario: TerminoGlosario[];
  entidades: EntidadKb[];
  ajustes: Record<string, any>;
  rangos: RangosSensores;
  intervalos: { fuente: string; productos: IntervaloGuia[] };
  recuperador: Recuperador;
  avisos: string[];
}

function leerJson(ruta: string): any {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch (e) {
    throw new Error(`No se pudo leer ${ruta}: ${(e as Error).message}`);
  }
}

/** Busca la cita en el texto ignorando tildes, mayúsculas y saltos de línea. */
export function citaPresente(texto: string, cita: string): boolean {
  const n = (s: string) => normalizar(s.replace(/[`*]/g, ''));
  return n(texto).includes(n(cita));
}

/** Problemas entre rangos_sensores.json y 06_SENSORES.md (vacío = todo coincide). */
export function verificarRangos(rangos: RangosSensores, textoFuente: string): string[] {
  const problemas: string[] = [];
  const revisar = (donde: string, cita: string | undefined, numeros: number[]) => {
    if (!cita) return problemas.push(`${donde}: falta la cita`);
    if (!citaPresente(textoFuente, cita)) problemas.push(`${donde}: la cita no está en ${rangos.fuente}: "${cita}"`);
    for (const x of numeros) if (!new RegExp(`(^|[^0-9])${x}([^0-9]|$)`).test(cita)) problemas.push(`${donde}: el valor ${x} no aparece en la cita`);
  };
  for (const [k, v] of Object.entries(rangos.variables)) {
    if (v.sin_rango_validado) {
      revisar(`${k}.sin_rango_validado`, v.cita, []);
      for (const campo of ['rango_recomendado', 'rango_habitual'] as const) {
        if (v[campo]) problemas.push(`${k}: no debe tener ${campo} porque la fuente no da rangos validados`);
      }
      continue;
    }
    for (const campo of ['rango_recomendado', 'rango_habitual'] as const) {
      const r = v[campo];
      if (r) revisar(`${k}.${campo}`, r.cita, [r.min, r.max]);
    }
  }
  return problemas;
}

/** Problemas entre intervalos_aplicacion.json y su fuente. */
export function verificarIntervalos(iv: { fuente: string; productos: IntervaloGuia[] }, textoFuente: string): string[] {
  const p: string[] = [];
  for (const x of iv.productos) {
    if (!citaPresente(textoFuente, x.cita)) p.push(`${x.producto}: la cita no está en ${iv.fuente}`);
    if (!citaPresente(textoFuente, x.producto)) p.push(`${x.producto}: el producto no está en ${iv.fuente}`);
    for (const n of [x.intervalo_dias, x.reinspeccion_dias]) if (n != null && !x.cita.includes(String(n))) p.push(`${x.producto}: ${n} no aparece en la cita`);
  }
  return p;
}

export interface Identidad {
  nombre: string;
  presentacion: string;
  para_el_modelo: string;
}

const IDENTIDAD_POR_DEFECTO: Identidad = { nombre: 'el asistente', presentacion: '', para_el_modelo: '' };

/**
 * Reemplaza {nombre} y {presentacion} (de ajustes/identidad.json) en los textos fijos de respuestas.json y en
 * el texto para el modelo. Así el nombre del asistente vive en un solo archivo.
 */
export function aplicarIdentidad(ajustes: Record<string, any>): void {
  const id: Identidad = { ...IDENTIDAD_POR_DEFECTO, ...(ajustes.identidad ?? {}) };
  const sust = (s: string) => s.replace(/\{nombre\}/g, id.nombre).replace(/\{presentacion\}/g, id.presentacion);
  const recorrer = (x: any): any =>
    typeof x === 'string' ? sust(x) : Array.isArray(x) ? x.map(recorrer) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, recorrer(v)])) : x;
  id.presentacion = sust(id.presentacion);
  ajustes.identidad = { ...id, para_el_modelo: sust(id.para_el_modelo) };
  if (ajustes.respuestas) ajustes.respuestas = recorrer(ajustes.respuestas);
}

/**
 * Carga los archivos .md y .json de conocimiento/ y reglas/ y arma el índice. Cada carga produce una
 * instantánea nueva que reemplaza a la anterior solo si todo salió bien (recargar nunca deja el chatbot a medias).
 */
export class BaseConocimiento {
  private inst: Instantanea | null = null;
  private version = 0;

  constructor(
    private readonly dirConocimiento: string,
    private readonly dirReglas: string,
    private readonly crearRecuperador: () => Recuperador = () => new Bm25Recuperador(),
  ) {}

  get actual(): Instantanea {
    if (!this.inst) return this.cargar();
    return this.inst;
  }

  cargar(): Instantanea {
    for (const d of [this.dirConocimiento, this.dirReglas]) if (!existsSync(d)) throw new Error(`No existe la carpeta ${d}`);
    const dirAjustes = join(this.dirReglas, 'ajustes');
    const ajustes: Record<string, any> = {};
    if (existsSync(dirAjustes)) {
      for (const f of readdirSync(dirAjustes).filter((x) => x.endsWith('.json'))) ajustes[f.replace(/\.json$/, '')] = leerJson(join(dirAjustes, f));
    }
    aplicarIdentidad(ajustes);
    const indice = ajustes.indice ?? {};
    const prefijos: Record<string, string> = indice.categorias_por_prefijo ?? {};
    const categoria = (archivo: string) =>
      Object.entries(prefijos).find(([p]) => archivo.startsWith(p))?.[1] ?? indice.categoria_por_defecto ?? 'GENERAL';

    const textos = new Map<string, string>();
    const fragmentos: Fragmento[] = [];
    // Archivos de registro (p. ej. CAMBIOS_CONOCIMIENTO.md) no son contenido del cultivo: no se indexan.
    const excluidos = new Set<string>(indice.archivos_excluidos ?? []);
    for (const f of readdirSync(this.dirConocimiento).filter((x) => x.endsWith('.md') && !excluidos.has(x)).sort()) {
      const t = readFileSync(join(this.dirConocimiento, f), 'utf8');
      textos.set(f, t);
      fragmentos.push(...dividir(f, t, { categoria: categoria(f), minimo: indice.fragmento_minimo, maximo: indice.fragmento_maximo }));
    }
    if (!fragmentos.length) throw new Error(`La carpeta ${this.dirConocimiento} no tiene archivos .md`);

    const reglas = new Map<string, string>();
    for (const f of readdirSync(this.dirReglas).filter((x) => x.endsWith('.md')).sort()) reglas.set(f, readFileSync(join(this.dirReglas, f), 'utf8'));
    if (existsSync(dirAjustes)) {
      for (const f of readdirSync(dirAjustes).filter((x) => x.endsWith('.md'))) reglas.set(`ajustes/${f}`, readFileSync(join(dirAjustes, f), 'utf8'));
    }

    const rangos = leerJson(join(this.dirConocimiento, 'rangos_sensores.json')) as RangosSensores;
    const ivRuta = join(this.dirConocimiento, 'intervalos_aplicacion.json');
    const intervalos = existsSync(ivRuta) ? leerJson(ivRuta) : { fuente: '', productos: [] };

    const avisos: string[] = [];
    const fuenteRangos = textos.get(rangos.fuente);
    if (!fuenteRangos) avisos.push(`rangos_sensores.json cita ${rangos.fuente}, que no está en la carpeta`);
    else avisos.push(...verificarRangos(rangos, fuenteRangos));
    const fuenteIv = textos.get(intervalos.fuente);
    if (intervalos.productos.length) {
      if (!fuenteIv) avisos.push(`intervalos_aplicacion.json cita ${intervalos.fuente}, que no está en la carpeta`);
      else avisos.push(...verificarIntervalos(intervalos, fuenteIv));
    }

    const glosario = glosarioDesde(fragmentos);
    const entidades = entidadesDesde(fragmentos, glosario);
    // Nombres populares respaldados por la base (reglas/ajustes/nombres_comunes.json): se entienden como la entidad.
    for (const n of (ajustes.nombres_comunes?.nombres ?? []) as { popular: string; entidad: string }[]) {
      const ne = normalizar(n.entidad);
      const e = entidades.find((x) => normalizar(x.nombre) === ne || normalizar(x.nombreCompleto).startsWith(ne));
      const a = normalizar(n.popular);
      if (e && !e.alias.includes(a)) e.alias.push(a);
      else if (!e) avisos.push(`nombres_comunes.json: no existe la entidad "${n.entidad}"`);
    }
    const sinonimos: string[][] = [
      ...glosario.map((g) => g.alias),
      ...entidades.map((e) => e.alias),
      ...((ajustes.comprension?.sinonimos ?? []) as string[][]).map((g) => g.map(normalizar)),
    ];
    const recuperador = this.crearRecuperador();
    // Los bloques de diseño del chatbot (p. ej. "ALERTAS INTELIGENTES PARA EL CHATBOT") no son contenido del cultivo:
    // no se indexan, así que nunca salen en una búsqueda. Siguen en `fragmentos` para que el código lea una alerta concreta.
    const bloquesInternos = ((indice.bloques_internos ?? []) as string[]).map(normalizar);
    const esBloqueInterno = (f: Fragmento) => bloquesInternos.some((b) => normalizar(f.bloque).startsWith(b));
    recuperador.indexar(
      fragmentos.filter((f) => !esBloqueInterno(f)),
      sinonimos,
    );
    configurarFrasesInternas(indice.frases_internas ?? []);

    this.inst = {
      version: ++this.version,
      cargadoEn: new Date(),
      fragmentos,
      reglas,
      textos,
      glosario,
      entidades,
      ajustes,
      rangos,
      intervalos,
      recuperador,
      avisos,
    };
    return this.inst;
  }
}
