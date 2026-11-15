import { RangosSensores, VariableSensor } from '../conocimiento/base-conocimiento';
import { diaLocal, diasEntre, horasEntre, sumarDias } from './fechas';
import { SensorLecturas } from './tipos';

/**
 * Cálculos sobre lecturas de sensores. Funciones puras: el código calcula, el modelo solo redacta.
 * Nunca estiman valores: si no hay lecturas, lo dicen.
 *
 * Qué se compara (verificado contra la BD el 14/11/2026):
 * - lo IDEAL es el rango recomendado de la guía técnica (06_SENSORES.md, vía rangos_sensores.json);
 * - lo ACEPTABLE es el rango que el docente configuró en el sensor (sensores.umbral_min / umbral_max);
 * - una variable sin rango validado en la guía se compara solo con el rango configurado (humedad del suelo);
 * - el pH y la luminosidad se muestran sin interpretar.
 */

export interface DiaSerie {
  dia: string;
  promedio: number;
  min: number;
  max: number;
  n: number;
}

export type Clasificacion = 'favorable' | 'aceptable' | 'desfavorable' | 'critica' | 'sin_rango' | 'sin_datos';
export type Tendencia = 'sube' | 'baja' | 'estable' | 'insuficiente';
export type Posicion = 'dentro' | 'baja' | 'alta';

export interface Estadistica {
  desde: string;
  hasta: string;
  min: number;
  max: number;
  promedio: number;
  n: number;
}

export interface AnalisisSensor {
  sensorId: number;
  loteId: number;
  tipo: string;
  nombre: string;
  unidad: string;
  sinDatos: boolean;
  sinRango: boolean;
  noInterpretar: boolean;
  noSeTrabaja: boolean;
  citaSinRango: string | null;
  ultima: { valor: number; fecha: string; horas: number; dias: number } | null;
  /** Lectura de las últimas `horas_vigencia_lectura` horas (48 h). */
  vigente: boolean;
  serie: DiaSerie[];
  /** Valor de la última lectura (lo que se muestra y se clasifica). */
  valorActual: number | null;
  estadistica: Estadistica | null;
  totalLecturas: number | null;
  primeraLectura: string | null;
  tendencia: Tendencia;
  variacion: number | null;
  diasConsecutivosFuera: number | null;
  clasificacion: Clasificacion;
  motivo: string;
  /** Ideal de la guía (si existe). */
  rangoReferencia: { min: number; max: number; etiqueta: string } | null;
  /** Rango configurado en el sensor (lo decide el docente en el módulo de sensores). */
  rangoConfigurado: { min: number; max: number } | null;
  posicionIdeal: Posicion | null;
  posicionConfigurado: Posicion | null;
  umbralSensor: { min: number | null; max: number | null };
  fueraUmbralSensor: boolean | null;
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Promedio, mínimo y máximo por día local. */
export function serieDiaria(lecturas: { valor: number; fecha: string }[]): DiaSerie[] {
  const m = new Map<string, number[]>();
  for (const l of lecturas) {
    const d = diaLocal(l.fecha);
    if (!m.has(d)) m.set(d, []);
    m.get(d)!.push(Number(l.valor));
  }
  return [...m.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dia, v]) => ({ dia, promedio: r1(v.reduce((s, x) => s + x, 0) / v.length), min: r1(Math.min(...v)), max: r1(Math.max(...v)), n: v.length }));
}

/** Últimos `dias` días calendario terminando en el último día con lecturas. */
export function ventana(serie: DiaSerie[], dias: number): DiaSerie[] {
  if (!serie.length) return [];
  const desde = sumarDias(serie[serie.length - 1].dia, -(dias - 1));
  return serie.filter((d) => d.dia >= desde);
}

/** Compara la primera y la segunda mitad de la serie. */
export function tendencia(serie: DiaSerie[], tolerancia: number): { tendencia: Tendencia; variacion: number | null } {
  if (serie.length < 2) return { tendencia: 'insuficiente', variacion: null };
  const mitad = Math.floor(serie.length / 2);
  const prom = (xs: DiaSerie[]) => xs.reduce((s, d) => s + d.promedio, 0) / xs.length;
  const a = prom(serie.slice(0, mitad));
  const b = prom(serie.slice(serie.length - mitad));
  const v = r1(b - a);
  return { tendencia: Math.abs(v) <= tolerancia ? 'estable' : v > 0 ? 'sube' : 'baja', variacion: v };
}

/** Días seguidos (contando hacia atrás desde el último, sin huecos de calendario) que cumplen la condición. */
export function diasConsecutivos(serie: DiaSerie[], cumple: (d: DiaSerie) => boolean): number {
  let n = 0;
  for (let i = serie.length - 1; i >= 0; i--) {
    if (!cumple(serie[i])) break;
    if (i < serie.length - 1 && sumarDias(serie[i].dia, 1) !== serie[i + 1].dia) break;
    n++;
  }
  return n;
}

function num(x: string | number | undefined, d: number): number {
  const n = Number(x);
  return Number.isFinite(n) ? n : d;
}

function posicion(x: number, r: { min: number; max: number } | null): Posicion | null {
  if (!r) return null;
  return x < r.min ? 'baja' : x > r.max ? 'alta' : 'dentro';
}

/** Rango configurado en el sensor (solo si tiene los dos extremos). */
export function rangoDelSensor(umbral: { min: number | null; max: number | null } | null | undefined): { min: number; max: number } | null {
  return umbral && umbral.min != null && umbral.max != null ? { min: Number(umbral.min), max: Number(umbral.max) } : null;
}

export interface ResultadoClasificacion {
  clasificacion: Clasificacion;
  motivo: string;
  fuera: number | null;
  referencia: { min: number; max: number; etiqueta: string } | null;
  posicionIdeal: Posicion | null;
  posicionConfigurado: Posicion | null;
}

/**
 * Clasifica un valor. `configurado` es el rango del sensor en la BD (puede faltar, p. ej. para un valor escrito por
 * el usuario). Los textos de `motivo` son frases completas y cortas, listas para mostrar.
 */
export function clasificar(v: VariableSensor, actual: number, serie: DiaSerie[], configurado: { min: number; max: number } | null = null): ResultadoClasificacion | null {
  const u = v.unidad;
  const conf = configurado ? `rango configurado en la granja (de ${dec(configurado.min)} a ${dec(configurado.max)}${u ? ` ${u}` : ''})` : null;
  const pc = posicion(actual, configurado);
  if (v.no_interpretar) return null;
  if (v.modelo === 'solo_rango_configurado' || (!v.rango_recomendado && !v.rango_habitual)) {
    if (!configurado) return null;
    const fuera = diasConsecutivos(serie, (d) => posicion(d.promedio, configurado) !== 'dentro');
    const motivo = pc === 'dentro' ? `está dentro del ${conf}` : `está por ${pc === 'alta' ? 'encima' : 'debajo'} del ${conf}`;
    return { clasificacion: pc === 'dentro' ? 'sin_rango' : 'desfavorable', motivo, fuera, referencia: null, posicionIdeal: null, posicionConfigurado: pc };
  }
  const opt = (v.rango_recomendado ?? v.rango_habitual)!;
  const ideal = `de ${dec(opt.min)} a ${dec(opt.max)} ${u}`;
  const pi = posicion(actual, opt);
  const cat = v.categorias ?? {};
  const critica = num(cat.dias_critica, 3);
  const fuera = configurado ? diasConsecutivos(serie, (d) => posicion(d.promedio, configurado) !== 'dentro') : null;
  let c: Clasificacion = 'favorable';
  let motivo = `está dentro de lo ideal (${ideal})`;
  if (pi !== 'dentro') {
    const algo = pi === 'alta' ? 'algo alta' : 'algo baja';
    if (!configurado) {
      [c, motivo] = ['aceptable', `está ${algo} para lo ideal (${ideal})`];
    } else if (pc === 'dentro') {
      [c, motivo] = ['aceptable', `está ${algo} para lo ideal (${ideal}), pero dentro del ${conf}`];
    } else {
      c = fuera != null && fuera >= critica ? 'critica' : 'desfavorable';
      motivo = `está por ${pc === 'alta' ? 'encima' : 'debajo'} del ${conf}${c === 'critica' ? ` desde hace ${fuera} días seguidos` : ''}; lo ideal es ${ideal}`;
    }
  }
  return { clasificacion: c, motivo, fuera, referencia: { min: opt.min, max: opt.max, etiqueta: v.rango_recomendado ? 'rango recomendado' : 'rango habitual' }, posicionIdeal: pi, posicionConfigurado: pc };
}

export function analizarSensor(s: SensorLecturas, rangos: RangosSensores, ahora: Date, dias?: number): AnalisisSensor {
  const v = rangos.variables[s.tipo];
  const nombre = v?.nombre ?? s.tipo.toLowerCase();
  // La unidad de la BD manda; "pH" no es una unidad que se escriba detrás del valor.
  const unidadBd = (s.unidad ?? '').trim();
  const unidad = /^ph$/i.test(unidadBd) ? '' : unidadBd || v?.unidad || '';
  const configurado = rangoDelSensor({ min: s.umbralMin, max: s.umbralMax });
  const base: AnalisisSensor = {
    sensorId: s.sensorId,
    loteId: s.loteId,
    tipo: s.tipo,
    nombre,
    unidad,
    sinDatos: s.lecturas.length === 0,
    sinRango: !v || !!v.sin_rango_validado,
    noInterpretar: !v || !!v.no_interpretar,
    noSeTrabaja: !!v?.no_se_trabaja,
    citaSinRango: v?.sin_rango_validado ? (v.cita ?? null) : null,
    ultima: null,
    vigente: false,
    serie: [],
    valorActual: null,
    estadistica: null,
    totalLecturas: s.totalLecturas ?? (s.lecturas.length || null),
    primeraLectura: s.primeraLectura ?? s.lecturas[0]?.fecha ?? null,
    tendencia: 'insuficiente',
    variacion: null,
    diasConsecutivosFuera: null,
    clasificacion: 'sin_datos',
    motivo: 'el sensor no tiene lecturas registradas',
    rangoReferencia: null,
    rangoConfigurado: configurado,
    posicionIdeal: null,
    posicionConfigurado: null,
    umbralSensor: { min: s.umbralMin, max: s.umbralMax },
    fueraUmbralSensor: null,
  };
  if (base.sinDatos) return base;

  const ult = s.lecturas[s.lecturas.length - 1];
  const horas = Math.max(0, Math.round(horasEntre(ult.fecha, ahora)));
  base.ultima = { valor: Number(ult.valor), fecha: ult.fecha, horas, dias: Math.max(0, diasEntre(ult.fecha, ahora)) };
  base.vigente = horas <= (rangos.horas_vigencia_lectura ?? 48);
  base.serie = ventana(serieDiaria(s.lecturas), dias ?? rangos.dias_analisis ?? 7);
  base.valorActual = base.ultima.valor;
  const desde = base.serie[0].dia;
  const enVentana = s.lecturas.filter((l) => diaLocal(l.fecha) >= desde).map((l) => Number(l.valor));
  base.estadistica = {
    desde,
    hasta: base.serie[base.serie.length - 1].dia,
    min: r2(Math.min(...enVentana)),
    max: r2(Math.max(...enVentana)),
    promedio: r2(enVentana.reduce((a, x) => a + x, 0) / enVentana.length),
    n: enVentana.length,
  };
  const t = tendencia(base.serie, v?.tolerancia_tendencia ?? 0);
  base.tendencia = t.tendencia;
  base.variacion = t.variacion;
  if (configurado) base.fueraUmbralSensor = posicion(base.ultima.valor, configurado) !== 'dentro';
  if (base.noInterpretar) {
    base.clasificacion = 'sin_rango';
    if (base.noSeTrabaja) base.motivo = 'esa variable ya no se trabaja en el módulo de sensores';
    else if (configurado) {
      // pH: se dice si está dentro o fuera del rango configurado y que la guía no trae un rango validado (sin contradecirse).
      const pc = posicion(base.ultima.valor, configurado);
      base.posicionConfigurado = pc;
      base.motivo = `está ${pc === 'dentro' ? 'dentro' : `por ${pc === 'alta' ? 'encima' : 'debajo'}`} del rango configurado en la granja (de ${dec(configurado.min)} a ${dec(configurado.max)}); la guía no trae un rango validado para el pH`;
    } else base.motivo = 'la guía no trae un rango validado, así que no lo interpreto';
    return base;
  }
  const c = clasificar(v, base.valorActual, base.serie, configurado);
  if (!c) {
    base.clasificacion = 'sin_rango';
    base.motivo = 'todavía no tiene un rango validado, así que no la interpreto';
    return base;
  }
  base.clasificacion = c.clasificacion;
  base.motivo = c.motivo;
  base.diasConsecutivosFuera = c.fuera;
  base.rangoReferencia = c.referencia;
  base.posicionIdeal = c.posicionIdeal;
  base.posicionConfigurado = c.posicionConfigurado;
  return base;
}

/** Hasta 2 decimales, con coma (31,42; 6,55; 18). Así se escriben los valores de sensores (Fase 1 del consolidado). */
export function dec(x: number): string {
  return String(Math.round(Number(x) * 100) / 100).replace('.', ',');
}
