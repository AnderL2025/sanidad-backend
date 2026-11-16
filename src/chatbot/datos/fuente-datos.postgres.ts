import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AfectacionesService } from '../../afectaciones/afectaciones.service';
import { FuenteDatos } from './fuente-datos';
import { HistorialTareasSql } from './historial-tareas.sql';
import { AfectacionInfo, HistorialTareas, LoteInfo, SensorLecturas } from './tipos';

const CACHE_MS = 5 * 60 * 1000;
/** Datos que cambian durante el día (afectaciones, lecturas, tareas): caché corta. */
const CACHE_CORTA_MS = 30 * 1000;

/** Datos reales de `guanabana_prueba`. Solo SELECT; nunca escribe. */
@Injectable()
export class FuenteDatosPostgres implements FuenteDatos {
  private readonly historial: HistorialTareasSql;
  private cache = new Map<string, { hasta: number; valor: unknown }>();

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly afectacionesSrv: AfectacionesService,
  ) {
    this.historial = new HistorialTareasSql(ds);
  }

  /**
   * Caché con deduplicación: se guarda la PROMESA, así N usuarios que piden lo mismo a la vez comparten una sola consulta
   * (Fase 6 del consolidado). Si la consulta falla, se borra para que la siguiente reintente.
   */
  private cacheado<T>(clave: string, fn: () => Promise<T>, ms = CACHE_MS): Promise<T> {
    const c = this.cache.get(clave);
    if (c && c.hasta > Date.now()) return c.valor as Promise<T>;
    const valor = fn().catch((e) => {
      this.cache.delete(clave);
      throw e;
    });
    this.cache.set(clave, { hasta: Date.now() + ms, valor });
    if (this.cache.size > 300) for (const [k, v] of this.cache) if (v.hasta <= Date.now()) this.cache.delete(k);
    return valor;
  }

  lotes(): Promise<LoteInfo[]> {
    return this.cacheado('lotes', async () =>
      (
        await this.ds.query(
          'SELECT l.id, l.codigo_lote, l.nombre_lote, l.estado::text AS estado, (SELECT COUNT(*)::int FROM plantas p WHERE p.lote_id = l.id) AS plantas FROM lotes l ORDER BY l.id',
        )
      ).map((r: any) => ({
        id: r.id,
        codigo: r.codigo_lote,
        nombre: r.nombre_lote,
        estado: r.estado,
        plantas: r.plantas,
      })),
    );
  }

  afectaciones(loteId?: number): Promise<AfectacionInfo[]> {
    return this.cacheado(`afs|${loteId ?? 'todos'}`, () => this.afectacionesBd(loteId), CACHE_CORTA_MS);
  }

  private async afectacionesBd(loteId?: number): Promise<AfectacionInfo[]> {
    const filas = await this.afectacionesSrv.listar({ lote_id: loteId, limite: 500 });
    const iso = (d: any) => (d ? new Date(d).toISOString() : null);
    return filas.map((a: any) => ({
      id: a.id,
      loteId: a.lote_id,
      planta: a.codigo_planta,
      tipo: a.tipo,
      nombre: a.nombre,
      nombreCientifico: a.nombre_cientifico,
      severidadInicial: a.severidad_inicial,
      severidad: a.severidad,
      estado: a.estado,
      estadoRegistro: a.estado_registro,
      fechaDeteccion: iso(a.fecha_deteccion)!,
      ultimoResultado: a.ultimo_resultado,
      eventos: (a.eventos ?? []).map((e: any) => ({
        id: e.id,
        tipo: e.tipo_evento,
        fecha: iso(e.fecha)!,
        severidad: e.severidad,
        resultado: e.resultado,
        insumo: e.insumo,
        dosis: e.dosis,
        dosisUnidad: e.dosis_unidad,
        tareaId: e.tarea_id,
        observacion: e.observacion,
        estado: e.estado,
      })),
    }));
  }

  historialTareas(loteId: number, dias: number): Promise<HistorialTareas> {
    return this.cacheado(`hist|${loteId}|${dias}`, () => this.historial.leer(loteId, dias), CACHE_CORTA_MS);
  }

  sensores(loteId: number | undefined, dias: number): Promise<SensorLecturas[]> {
    return this.cacheado(`sens|${loteId ?? 'todos'}|${dias}`, () => this.sensoresBd(loteId, dias), CACHE_CORTA_MS);
  }

  private async sensoresBd(loteId: number | undefined, dias: number): Promise<SensorLecturas[]> {
    const sensores = await this.ds.query(
      `SELECT s.id, d.lote_id, d.nombre AS dispositivo, s.tipo::text AS tipo, s.unidad,
              s.umbral_min::float AS umbral_min, s.umbral_max::float AS umbral_max,
              (SELECT count(*)::int FROM lecturas x WHERE x.sensor_id = s.id) AS total,
              (SELECT to_char(min(x.fecha_registro), 'YYYY-MM-DD"T"HH24:MI:SS') FROM lecturas x WHERE x.sensor_id = s.id) AS primera
         FROM sensores s JOIN dispositivos d ON d.id = s.dispositivo_id
        WHERE d.activo IS NOT FALSE AND ($1::int IS NULL OR d.lote_id = $1)
        ORDER BY d.lote_id, s.id`,
      [loteId ?? null],
    );
    if (!sensores.length) return [];
    // Las lecturas son "timestamp sin zona" en hora de Ecuador: se entregan como texto local.
    const lecturas = await this.ds.query(
      `SELECT l.sensor_id, l.valor::float AS valor, to_char(l.fecha_registro, 'YYYY-MM-DD"T"HH24:MI:SS') AS fecha
         FROM lecturas l
         JOIN (SELECT sensor_id, max(fecha_registro) AS m FROM lecturas WHERE sensor_id = ANY($1) GROUP BY sensor_id) u
           ON u.sensor_id = l.sensor_id
        WHERE l.sensor_id = ANY($1) AND l.fecha_registro > u.m - make_interval(days => $2)
        ORDER BY l.sensor_id, l.fecha_registro`,
      [sensores.map((s: any) => s.id), dias],
    );
    return sensores.map((s: any) => ({
      sensorId: s.id,
      loteId: s.lote_id,
      dispositivo: s.dispositivo,
      tipo: s.tipo,
      unidad: s.unidad,
      umbralMin: s.umbral_min,
      umbralMax: s.umbral_max,
      lecturas: lecturas.filter((l: any) => l.sensor_id === s.id).map((l: any) => ({ valor: l.valor, fecha: l.fecha })),
      totalLecturas: s.total,
      primeraLectura: s.primera,
    }));
  }

  productosRegistrados(): Promise<string[]> {
    return this.cacheado('productos', async () =>
      (
        await this.ds.query(
          `SELECT nombre FROM insumos WHERE estado = 'ACTIVO'
           UNION SELECT nombre_comun FROM fito_catalogo WHERE tipo = 'TRATAMIENTO' AND estado = 'ACTIVO'`,
        )
      ).map((r: any) => r.nombre as string),
    );
  }
}
