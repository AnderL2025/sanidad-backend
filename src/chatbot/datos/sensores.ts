import { RangosSensores, VariableSensor } from '../conocimiento/base-conocimiento';
import { diaLocal, horasEntre, sumarDias } from './fechas';
import { SensorLecturas } from './tipos';

/**
 * Cálculos sobre lecturas de sensores. Funciones puras: el código calcula, el modelo solo redacta.
 * Nunca estiman valores: si no hay lecturas, lo dicen.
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

export interface AnalisisSensor {
  sensorId: number;
  loteId: number;
  tipo: string;
  nombre: string;
  unidad: string;
  sinDatos: boolean;
  sinRango: boolean;
  citaSinRango: string | null;
  ultima: { valor: number; fecha: string; horas: number } | null;
  vigente: boolean;
  serie: DiaSerie[];
  valorActual: number | null; // promedio del último día con lecturas
  tendencia: Tendencia;
  variacion: number | null;
  diasConsecutivosSobreRiesgo: number | null;
  diasConsecutivosBajo: number | null;
  diasConsecutivosFuera: number | null;
  clasificacion: Clasificacion;
  motivo: string;
  rangoReferencia: { min: number; max: number; etiqueta: string } | null;
  umbralRiesgo: number | null;
  umbralSensor: { min: number | null; max: number | null };
  fueraUmbralSensor: boolean | null;
  riesgo: string | null;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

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

export function clasificar(v: VariableSensor, actual: number, serie: DiaSerie[]) {
  const cat = v.categorias ?? {};
  if (v.modelo === 'humedad_fungosa' && v.rango_habitual && v.umbral_riesgo_fungoso) {
    const hab = v.rango_habitual;
    const u = v.umbral_riesgo_fungoso.valor;
    const varios = num(cat.dias_varios, 3);
    const critica = num(cat.dias_critica, 5);
    const sobre = diasConsecutivos(serie, (d) => d.promedio > u);
    const bajo = diasConsecutivos(serie, (d) => d.promedio < hab.min);
    let c: Clasificacion = 'favorable';
    let motivo = `dentro del rango habitual (${hab.min} a ${hab.max} ${v.unidad}) y sin superar el ${u} ${v.unidad}`;
    if (sobre >= critica) [c, motivo] = ['critica', `por encima del ${u} ${v.unidad} durante ${sobre} días consecutivos`];
    else if (actual > hab.max) [c, motivo] = ['desfavorable', `por encima del rango habitual (${hab.min} a ${hab.max} ${v.unidad})`];
    else if (sobre >= varios) [c, motivo] = ['desfavorable', `por encima del ${u} ${v.unidad} durante ${sobre} días consecutivos`];
    else if (bajo >= varios) [c, motivo] = ['desfavorable', `por debajo del ${hab.min} ${v.unidad} durante ${bajo} días consecutivos`];
    else if (actual > u) [c, motivo] = ['aceptable', `por encima del ${u} ${v.unidad}, sin persistir ${varios} días`];
    else if (actual < hab.min) [c, motivo] = ['aceptable', `por debajo del rango habitual (${hab.min} ${v.unidad}), sin persistir ${varios} días`];
    return { clasificacion: c, motivo, sobre, bajo, fuera: null as number | null, referencia: { min: hab.min, max: hab.max, etiqueta: 'rango habitual' }, umbralRiesgo: u };
  }
  const opt = v.rango_recomendado ?? v.rango_habitual;
  const tol = v.umbral_operativo_documentado ?? opt;
  if (!opt || !tol) return null;
  const critica = num(cat.dias_critica, 3);
  const fueraTol = (x: number) => x < tol.min || x > tol.max;
  const fuera = diasConsecutivos(serie, (d) => fueraTol(d.promedio));
  let c: Clasificacion = 'favorable';
  let motivo = `dentro del rango recomendado (${opt.min} a ${opt.max} ${v.unidad})`;
  if (fuera >= critica) [c, motivo] = ['critica', `fuera de ${tol.min} a ${tol.max} ${v.unidad} durante ${fuera} días consecutivos`];
  else if (fueraTol(actual)) [c, motivo] = ['desfavorable', `fuera de ${tol.min} a ${tol.max} ${v.unidad}`];
  else if (actual < opt.min || actual > opt.max) [c, motivo] = ['aceptable', `fuera del rango recomendado (${opt.min} a ${opt.max} ${v.unidad}) pero dentro de ${tol.min} a ${tol.max} ${v.unidad}`];
  return { clasificacion: c, motivo, sobre: null as number | null, bajo: null as number | null, fuera, referencia: { min: opt.min, max: opt.max, etiqueta: 'rango recomendado' }, umbralRiesgo: null };
}

export function analizarSensor(s: SensorLecturas, rangos: RangosSensores, ahora: Date, dias?: number): AnalisisSensor {
  const v = rangos.variables[s.tipo];
  const nombre = v?.nombre ?? s.tipo.toLowerCase();
  const unidad = v?.unidad || s.unidad || '';
  const base: AnalisisSensor = {
    sensorId: s.sensorId,
    loteId: s.loteId,
    tipo: s.tipo,
    nombre,
    unidad,
    sinDatos: s.lecturas.length === 0,
    sinRango: !v || !!v.sin_rango_validado,
    citaSinRango: v?.sin_rango_validado ? (v.cita ?? null) : null,
    ultima: null,
    vigente: false,
    serie: [],
    valorActual: null,
    tendencia: 'insuficiente',
    variacion: null,
    diasConsecutivosSobreRiesgo: null,
    diasConsecutivosBajo: null,
    diasConsecutivosFuera: null,
    clasificacion: 'sin_datos',
    motivo: 'el sensor no tiene lecturas registradas',
    rangoReferencia: null,
    umbralRiesgo: null,
    umbralSensor: { min: s.umbralMin, max: s.umbralMax },
    fueraUmbralSensor: null,
    riesgo: null,
  };
  if (base.sinDatos) return base;

  const ult = s.lecturas[s.lecturas.length - 1];
  const horas = Math.max(0, Math.round(horasEntre(ult.fecha, ahora)));
  base.ultima = { valor: Number(ult.valor), fecha: ult.fecha, horas };
  base.vigente = horas <= (rangos.horas_vigencia_lectura ?? 24);
  base.serie = ventana(serieDiaria(s.lecturas), dias ?? rangos.dias_analisis ?? 7);
  base.valorActual = base.serie[base.serie.length - 1].promedio;
  const t = tendencia(base.serie, v?.tolerancia_tendencia ?? 0);
  base.tendencia = t.tendencia;
  base.variacion = t.variacion;
  if (s.umbralMin != null || s.umbralMax != null) {
    base.fueraUmbralSensor = (s.umbralMin != null && base.ultima.valor < s.umbralMin) || (s.umbralMax != null && base.ultima.valor > s.umbralMax);
  }
  if (base.sinRango) {
    base.clasificacion = 'sin_rango';
    base.motivo = 'la base de conocimientos no tiene un rango validado para esta variable';
    return base;
  }
  const c = clasificar(v, base.valorActual, base.serie);
  if (!c) {
    base.clasificacion = 'sin_rango';
    base.motivo = 'la base de conocimientos no tiene un rango validado para esta variable';
    return base;
  }
  base.clasificacion = c.clasificacion;
  base.motivo = c.motivo;
  base.diasConsecutivosSobreRiesgo = c.sobre;
  base.diasConsecutivosBajo = c.bajo;
  base.diasConsecutivosFuera = c.fuera;
  base.rangoReferencia = c.referencia;
  base.umbralRiesgo = c.umbralRiesgo;
  if (v.modelo === 'humedad_fungosa') base.riesgo = rangos.riesgo_por_categoria?.[c.clasificacion] ?? null;
  return base;
}
