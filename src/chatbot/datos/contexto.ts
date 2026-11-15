import { IntervaloGuia, Instantanea } from '../conocimiento/base-conocimiento';
import { buscarEntidades } from '../conocimiento/lexico';
import { diaLocal, fechaCorta } from './fechas';
import { normalizar } from '../conocimiento/texto';
import { compararLotes, FilaComparacion, FilaTendencia, resumirLote, ResumenLote, tendencias } from './analisis';
import { Aplicacion, aplicacionesDelLote, calcularFrecuencia, Comparacion, compararConGuia, Frecuencia } from './frecuencias';
import { FuenteDatos, FuenteLabores } from './fuente-datos';
import { AnalisisSensor, analizarSensor } from './sensores';
import { AfectacionInfo, HistorialTareas, LaborPendiente, LoteInfo } from './tipos';

/** Qué datos necesita la consulta (el orquestador lo decide según la intención). */
export interface Necesidades {
  afectaciones?: boolean;
  tareas?: boolean;
  frecuencia?: { entidad: string | null } | null;
  sensores?: boolean;
  labores?: boolean;
  comparacion?: boolean;
  tendencias?: { desde: string; tipo?: string } | null;
}

export interface FrecuenciaProducto {
  producto: string;
  calculo: Frecuencia;
  guia: IntervaloGuia | null;
  comparacion: Comparacion;
}

export interface ContextoFrecuencia {
  filtroEntidad: string | null;
  aplicaciones: Aplicacion[];
  total: Frecuencia;
  porProducto: FrecuenciaProducto[];
  sinObjetivo: number; // aplicaciones cuya tarea no dice qué se trataba
  origen: HistorialTareas['origen'];
}

export interface ContextoConsulta {
  lote: LoteInfo | null;
  lotesConsultados: LoteInfo[];
  afectaciones: AfectacionInfo[] | null;
  resumen: ResumenLote | null;
  historial: HistorialTareas | null;
  frecuencia: ContextoFrecuencia | null;
  sensores: AnalisisSensor[] | null;
  /** Lotes que tienen circuito de sensores (cada lote tiene el suyo). */
  lotesConSensores?: number[];
  labores: { ok: boolean; labores: LaborPendiente[] } | null;
  comparacion: FilaComparacion[] | null;
  tendencias: FilaTendencia[] | null;
  productosRegistrados: string[];
  /** Registros que contradicen lo técnico (p. ej. producto prohibido aplicado). */
  discrepancias: string[];
  avisos: string[];
}

/** Arma el contexto operativo de una consulta. Solo lee datos; no interpreta ni diagnostica. */
export class ConstructorContexto {
  constructor(
    private readonly datos: FuenteDatos,
    private readonly labores: FuenteLabores,
  ) {}

  async construir(kb: Instantanea, lote: LoteInfo | null, nec: Necesidades, ahora: Date, authHeader?: string): Promise<ContextoConsulta> {
    const ctx: ContextoConsulta = {
      lote, lotesConsultados: [], afectaciones: null, resumen: null, historial: null, frecuencia: null, sensores: null,
      labores: null, comparacion: null, tendencias: null, productosRegistrados: [], discrepancias: [], avisos: [],
    };
    const cfgF = kb.ajustes.frecuencias ?? {};
    const necesitaAfs = nec.afectaciones || nec.frecuencia || nec.comparacion || nec.tendencias;

    const [afs, historial, lotes, productos, labores] = await Promise.all([
      necesitaAfs ? this.datos.afectaciones(nec.comparacion || nec.tendencias ? undefined : lote?.id) : Promise.resolve(null),
      lote && (nec.tareas || nec.frecuencia) ? this.datos.historialTareas(lote.id, Number(cfgF.dias_historial ?? 180)) : Promise.resolve(null),
      nec.comparacion ? this.datos.lotes() : Promise.resolve(null),
      this.datos.productosRegistrados(),
      nec.labores ? this.labores.pendientes(authHeader) : Promise.resolve(null),
    ]);
    ctx.productosRegistrados = productos;

    if (afs) {
      ctx.afectaciones = lote ? afs.filter((a) => a.loteId === lote.id) : afs;
      if (lote) ctx.resumen = resumirLote(lote.id, afs);
    }
    if (historial) {
      ctx.historial = historial;
      if (historial.aviso) ctx.avisos.push(historial.aviso);
    }
    if (labores) {
      ctx.labores = { ok: labores.ok, labores: labores.labores };
      if (labores.aviso) ctx.avisos.push(labores.aviso);
    }
    if (nec.comparacion && afs && lotes) ctx.comparacion = compararLotes(afs, lotes);
    if (nec.tendencias && afs) ctx.tendencias = tendencias(afs, nec.tendencias.desde, nec.tendencias.tipo);

    if (nec.frecuencia && lote) ctx.frecuencia = this.frecuencia(kb, historial, ctx.afectaciones ?? [], nec.frecuencia.entidad, ahora);

    if (nec.sensores) {
      const dias = kb.rangos.dias_analisis ?? 7;
      const sens = await this.datos.sensores(lote?.id, dias);
      ctx.sensores = sens.map((s) => analizarSensor(s, kb.rangos, ahora, dias));
      ctx.lotesConSensores = [...new Set(sens.map((s) => s.loteId))];
      if (!sens.length && lote) ctx.lotesConSensores = [...new Set((await this.datos.sensores(undefined, 1)).map((s) => s.loteId))];
      if (!sens.length) ctx.avisos.push(lote ? `${/^lote\b/i.test(lote.nombre) ? `El ${lote.nombre}` : lote.nombre} no tiene un circuito de sensores registrado, así que no hay mediciones de ese lote.` : 'No hay circuitos de sensores registrados, así que no hay mediciones.');
    }

    ctx.discrepancias = this.discrepancias(kb, historial, ctx.afectaciones ?? []);
    return ctx;
  }

  private frecuencia(kb: Instantanea, historial: HistorialTareas | null, afs: AfectacionInfo[], entidad: string | null, ahora: Date): ContextoFrecuencia {
    const cfg = kb.ajustes.frecuencias ?? {};
    const enfermedadesYPlagas = kb.entidades.filter((e) => e.tipo === 'ENFERMEDAD' || e.tipo === 'PLAGA');
    const identificar = (texto: string) => buscarEntidades(texto, enfermedadesYPlagas)[0]?.nombre ?? null;
    let aps = aplicacionesDelLote(historial?.tareas ?? [], afs, cfg.tipos_tarea_aplicacion ?? [], identificar);
    const sinObjetivo = aps.filter((a) => !a.objetivo).length;
    if (entidad) aps = aps.filter((a) => a.objetivo && normalizar(a.objetivo) === normalizar(entidad));
    const tol = Number(cfg.tolerancia_relativa ?? 0.25);
    const grupos = new Map<string, Aplicacion[]>();
    for (const a of aps) {
      const p = a.insumos[0] ?? 'sin producto registrado';
      if (!grupos.has(p)) grupos.set(p, []);
      grupos.get(p)!.push(a);
    }
    const porProducto = [...grupos.entries()].map(([producto, lista]) => {
      const guia = this.guiaPara(kb, producto);
      const calculo = calcularFrecuencia(lista, ahora);
      return { producto, calculo, guia, comparacion: compararConGuia(calculo, guia?.intervalo_dias ?? null, tol) };
    });
    return { filtroEntidad: entidad, aplicaciones: aps, total: calcularFrecuencia(aps, ahora), porProducto, sinObjetivo, origen: historial?.origen ?? 'bitacora' };
  }

  private guiaPara(kb: Instantanea, producto: string): IntervaloGuia | null {
    const p = normalizar(producto);
    return kb.intervalos.productos.find((g) => [g.producto, ...(g.alias ?? [])].some((a) => p.includes(normalizar(a)))) ?? null;
  }

  private discrepancias(kb: Instantanea, historial: HistorialTareas | null, afs: AfectacionInfo[]): string[] {
    const restringidos: { nombre: string }[] = kb.ajustes.validacion?.productos_restringidos ?? [];
    // Una entrada por producto y día (la tarea y su tratamiento en la bitácora son la misma aplicación).
    const out = new Map<string, string>();
    const revisar = (insumo: string | null, dia: string, detalle: string) => {
      if (!insumo) return;
      const r = restringidos.find((x) => normalizar(insumo).includes(normalizar(x.nombre)));
      const clave = `${normalizar(insumo)}|${dia}`;
      if (r && !out.has(clave)) out.set(clave, `Hay registrada una aplicación de ${insumo} el ${fechaCorta(dia)} (${detalle}), pero el ${insumo.toLowerCase()} está prohibido o sin registro vigente en Ecuador.`);
    };
    for (const t of historial?.tareas ?? []) for (const i of t.insumos) revisar(i.nombre, diaLocal(t.fechaFinalizacion ?? t.fechaInicio ?? '1970-01-01'), `tarea ${t.id}`);
    for (const a of afs) for (const e of a.eventos) if (e.tipo === 'TRATAMIENTO' && e.estado !== 'ANULADO') revisar(e.insumo, diaLocal(e.fecha), `tratamiento de ${a.nombre}`);
    return [...out.values()];
  }
}
