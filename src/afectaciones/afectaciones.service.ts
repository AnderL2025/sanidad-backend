import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { ErpClient } from '../erp/erp.client';
import { DIAS_ATRAS_MAX } from '../common/validacion';
import { UsuarioSesion } from '../auth/guards/sesion.guard';
import { FitoAfectacion } from './fito-afectacion.entity';
import { CambiarEstadoDto, CrearDeteccionDto, CrearSeguimientoDto, CrearTratamientoDto } from './dto/afectaciones.dto';

const ROLES_VALIDADORES = ['DOCENTE', 'ADMINISTRADOR'];

/** Identificación del envío: id_cliente y uuid llevan el mismo valor (o ninguno, y el uuid lo pone la base). */
type Claves = { idCliente: string | null; uuid?: string };

export interface FiltroAfectaciones {
  planta_id?: number;
  lote_id?: number;
  estado?: string[]; // ABIERTA, EN_SEGUIMIENTO, RESUELTA, ANULADA
  tipo?: 'ENFERMEDAD' | 'PLAGA';
  limite?: number;
}

@Injectable()
export class AfectacionesService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly erp: ErpClient,
  ) {}

  // ───────────────────────── escritura ─────────────────────────

  async registrarDeteccion(u: UsuarioSesion, auth: string, dto: CrearDeteccionDto) {
    const claves = this.claves(dto);
    const dup = await this.buscarDuplicado(claves);
    if (dup) return this.respuesta(dup, true);

    const fecha = this.fecha(dto.fecha);
    const ficha = await this.ds.query('SELECT id, tipo, estado, nombre_comun FROM fito_catalogo WHERE id = $1', [dto.catalogo_id]);
    if (!ficha.length || ficha[0].estado !== 'ACTIVO') throw new BadRequestException(`La ficha ${dto.catalogo_id} no existe o está inactiva`);
    if (!['ENFERMEDAD', 'PLAGA'].includes(ficha[0].tipo)) {
      throw new BadRequestException('Una detección debe ser de una ENFERMEDAD o una PLAGA (no de un tratamiento)');
    }
    const planta = await this.planta(dto.planta_id);
    if (dto.tarea_id) await this.comprobarTarea(dto.tarea_id, auth, planta.lote_id);

    const ev = await this.guardar(claves, async (m) => {
      const e = await this.insertar(m, {
        tipoEvento: 'DETECCION', afectacionId: null, plantaId: planta.id, loteId: planta.lote_id,
        catalogoId: dto.catalogo_id, severidad: dto.severidad, fecha, tareaId: dto.tarea_id ?? null,
        observacion: dto.observacion ?? null, registradoPor: u.id, ...claves,
      });
      await this.auditar(m, u.id, 'INSERT', e.id, `Detección de ${ficha[0].nombre_comun} (${dto.severidad}) en planta ${planta.codigo_planta}`);
      return e;
    });
    return this.respuesta(ev);
  }

  async registrarTratamiento(u: UsuarioSesion, auth: string, afectacionId: number, dto: CrearTratamientoDto) {
    const claves = this.claves(dto);
    const dup = await this.buscarDuplicado(claves);
    if (dup) return this.respuesta(dup, true);

    const det = await this.deteccionActiva(afectacionId);
    const fecha = this.fechaDeEvento(dto.fecha, det);
    const ins = await this.ds.query('SELECT id, nombre, unidad, estado FROM insumos WHERE id = $1', [dto.insumo_id]);
    if (!ins.length || ins[0].estado !== 'ACTIVO') throw new BadRequestException(`El insumo ${dto.insumo_id} no existe o está inactivo`);
    if (dto.catalogo_id) {
      const c = await this.ds.query('SELECT tipo, estado FROM fito_catalogo WHERE id = $1', [dto.catalogo_id]);
      if (!c.length || c[0].estado !== 'ACTIVO') throw new BadRequestException(`La ficha ${dto.catalogo_id} no existe o está inactiva`);
      if (c[0].tipo !== 'TRATAMIENTO') throw new BadRequestException('catalogo_id debe ser una ficha de tipo TRATAMIENTO');
    }
    await this.comprobarTarea(dto.tarea_id, auth, det.lote_id);

    const ev = await this.guardar(claves, async (m) => {
      await this.bloquearActiva(m, afectacionId);
      const e = await this.insertar(m, {
        tipoEvento: 'TRATAMIENTO', afectacionId, plantaId: det.planta_id, loteId: det.lote_id,
        catalogoId: dto.catalogo_id ?? null, fecha, tareaId: dto.tarea_id, insumoId: dto.insumo_id,
        dosis: String(dto.dosis), dosisUnidad: dto.dosis_unidad.trim(), observacion: dto.observacion ?? null,
        registradoPor: u.id, ...claves,
      });
      await this.auditar(m, u.id, 'INSERT', e.id, `Tratamiento con ${ins[0].nombre} (${dto.dosis} ${dto.dosis_unidad}) sobre la afectación ${afectacionId}`);
      return e;
    });
    return this.respuesta(ev);
  }

  async registrarSeguimiento(u: UsuarioSesion, auth: string, afectacionId: number, dto: CrearSeguimientoDto) {
    const claves = this.claves(dto);
    const dup = await this.buscarDuplicado(claves);
    if (dup) return this.respuesta(dup, true);

    const det = await this.deteccionActiva(afectacionId);
    const fecha = this.fechaDeEvento(dto.fecha, det);
    await this.comprobarTarea(dto.tarea_id, auth, det.lote_id);

    const ev = await this.guardar(claves, async (m) => {
      await this.bloquearActiva(m, afectacionId);
      // DEF-23: la vista pasa a EN_SEGUIMIENTO con cualquier evento posterior a la detección. Un seguimiento sobre algo
      // nunca tratado la sacaba de «Por tratar» sin que nadie la tratara. Solo «Descartada» (falsa alarma) cierra sin
      // tratamiento. Va después del bloqueo: un tratamiento anulado a la vez no se cuela. No se toca la vista compartida.
      if (dto.resultado !== 'DESCARTADA') {
        const t = await m.query(
          `SELECT count(*)::int AS n FROM fito_afectaciones WHERE afectacion_id = $1 AND tipo_evento = 'TRATAMIENTO' AND estado <> 'ANULADO'`,
          [afectacionId],
        );
        if (!Number(t[0]?.n)) {
          throw new ConflictException(
            'Esta afectación todavía no tiene un tratamiento: primero registra el tratamiento. Si fue una falsa alarma, registra la reinspección como «Descartada».',
          );
        }
        // DEF-29 (pruebas en teléfono del 07/12): no basta con que exista un tratamiento, tiene que ser anterior o del
        // mismo día que la reinspección. Una reinspección guardada sin conexión sobre algo sin tratar se aceptó horas
        // después, al registrarse el tratamiento, y el historial mostró una mejora observada antes de tratar. El mismo
        // día vale aunque la hora sea posterior (caso normal en campo); el día se cuenta en hora de Ecuador.
        const previos = await m.query(
          `SELECT count(*)::int AS n FROM fito_afectaciones WHERE afectacion_id = $1 AND tipo_evento = 'TRATAMIENTO' AND estado <> 'ANULADO'
             AND (fecha AT TIME ZONE 'America/Guayaquil')::date <= ($2::timestamptz AT TIME ZONE 'America/Guayaquil')::date`,
          [afectacionId, fecha],
        );
        if (!Number(previos[0]?.n)) {
          throw new ConflictException(
            'La reinspección es anterior al tratamiento de esta afectación: una reinspección observa el efecto de un tratamiento ya aplicado. Regístrala con una fecha posterior (o del mismo día) al tratamiento.',
          );
        }
      }
      const e = await this.insertar(m, {
        tipoEvento: 'SEGUIMIENTO', afectacionId, plantaId: det.planta_id, loteId: det.lote_id,
        severidad: dto.severidad ?? null, resultado: dto.resultado, fecha, tareaId: dto.tarea_id,
        observacion: dto.observacion ?? null, registradoPor: u.id, ...claves,
      });
      await this.auditar(m, u.id, 'INSERT', e.id, `Seguimiento (${dto.resultado}) de la afectación ${afectacionId}`);
      return e;
    });
    return this.respuesta(ev);
  }

  /** Validar o anular un evento. Solo docente/administrador. Anular la DETECCION anula la afectación. */
  async cambiarEstado(u: UsuarioSesion, eventoId: number, dto: CambiarEstadoDto) {
    if (!ROLES_VALIDADORES.includes(u.rol.toUpperCase())) {
      throw new ForbiddenException('Solo un docente o administrador puede validar o anular registros');
    }
    const r = await this.ds.query('SELECT id, tipo_evento, afectacion_id, estado FROM fito_afectaciones WHERE id = $1', [eventoId]);
    if (!r.length) throw new NotFoundException(`Evento ${eventoId} no encontrado`);
    const ev = r[0];
    if (ev.estado === 'ANULADO') throw new ConflictException('El evento ya está anulado y no puede cambiar de estado');
    if (dto.estado === 'VALIDADO' && ev.estado === 'VALIDADO') throw new ConflictException('El evento ya está validado');
    if (dto.estado === 'ANULADO' && !dto.motivo?.trim()) throw new BadRequestException('Indica el motivo de la anulación');
    // INC-09: validar un tratamiento o seguimiento de una afectación anulada daba 500 (lo rechazaba el disparador).
    if (ev.tipo_evento !== 'DETECCION' && dto.estado === 'VALIDADO') {
      const d = await this.ds.query('SELECT estado FROM fito_afectaciones WHERE id = $1', [ev.afectacion_id]);
      if (d[0]?.estado === 'ANULADO') throw new ConflictException('La afectación está anulada: sus eventos ya no se pueden validar');
    }

    await this.ds.transaction(async (m) => {
      // Concurrencia: se bloquea la detección (todas las operaciones de una afectación pasan por esa fila) y el UPDATE es
      // condicional: si otro docente lo anuló o validó un instante antes, este cambio no se aplica dos veces.
      const det = await m.query('SELECT estado FROM fito_afectaciones WHERE id = $1 FOR UPDATE', [ev.afectacion_id ?? ev.id]);
      if (ev.tipo_evento !== 'DETECCION' && dto.estado === 'VALIDADO' && det[0]?.estado === 'ANULADO') {
        throw new ConflictException('La afectación está anulada: sus eventos ya no se pueden validar');
      }
      const r = await m.query(
        `UPDATE fito_afectaciones SET estado = $2 WHERE id = $1 AND estado <> 'ANULADO' AND estado <> $2 RETURNING id`,
        [eventoId, dto.estado],
      );
      const filas = Array.isArray(r[0]) ? r[0] : r;
      if (!filas.length) throw new ConflictException('El evento cambió mientras tanto (ya estaba anulado o validado); vuelve a cargarlo');
      const accion = dto.estado === 'ANULADO' ? 'Anulación' : 'Validación';
      const extra = ev.tipo_evento === 'DETECCION' && dto.estado === 'ANULADO' ? ' (anula la afectación completa)' : '';
      await this.auditar(m, u.id, 'UPDATE', eventoId, `${accion} del evento ${ev.tipo_evento}${extra}${dto.motivo ? `: ${dto.motivo.trim()}` : ''}`);
    });
    return this.detalle(ev.afectacion_id ?? ev.id);
  }

  // ───────────────────────── lectura ─────────────────────────

  /** Afectaciones (una por DETECCION) con su estado calculado por la vista y su línea de tiempo. */
  async listar(f: FiltroAfectaciones) {
    const w: string[] = [];
    const p: any[] = [];
    const add = (cond: string, v: any) => { p.push(v); w.push(cond.replace('?', `$${p.length}`)); };
    if (f.planta_id) add('v.planta_id = ?', f.planta_id);
    if (f.lote_id) add('v.lote_id = ?', f.lote_id);
    if (f.estado?.length) add('v.estado_afectacion = ANY(?)', f.estado);
    if (f.tipo) add('c.tipo = ?', f.tipo);
    const limite = Math.min(Math.max(f.limite ?? 200, 1), 500);
    const filas = await this.ds.query(
      `${this.SELECT_AFECTACION} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY v.fecha_ultimo_evento DESC, v.afectacion_id DESC LIMIT ${limite}`,
      p,
    );
    return this.conEventos(filas);
  }

  /** Las que aún se pueden tratar o reinspeccionar (ABIERTA o EN_SEGUIMIENTO). */
  abiertas(plantaId?: number, loteId?: number) {
    // Tope 500 (no 200): la pantalla Pendientes de la app pide todas las activas de la granja sin «limite» y con el tope
    // anterior, pasadas las 200, las más viejas desaparecían de la lista sin aviso.
    return this.listar({ planta_id: plantaId, lote_id: loteId, estado: ['ABIERTA', 'EN_SEGUIMIENTO'], limite: 500 });
  }

  /**
   * Plazos de reinspección por severidad (tabla `reinspeccion_dias`). Los administra Gestión Agronómica: aquí solo se
   * leen, para que la app calcule cuándo toca reinspeccionar sin decidirlo ni guardarlo en su código.
   */
  plazosReinspeccion(): Promise<{ severidad: string; dias: number }[]> {
    return this.ds.query(`SELECT severidad, dias::int AS dias FROM reinspeccion_dias ORDER BY dias`);
  }

  /** Conteos para las listas de la app (los lotes y plantas en sí los entrega el ERP). Excluye las anuladas. */
  async resumen(loteId?: number) {
    const base = `SELECT v.lote_id, v.planta_id, c.tipo, v.estado_afectacion AS estado, v.fecha_deteccion
                    FROM v_fito_afectaciones_estado v JOIN fito_catalogo c ON c.id = v.catalogo_id
                   WHERE v.estado_afectacion <> 'ANULADA'`;
    const agg = (clave: string) => `
      SELECT ${clave},
             count(*) FILTER (WHERE tipo = 'ENFERMEDAD')::int AS enfermedades,
             count(*) FILTER (WHERE tipo = 'PLAGA')::int AS plagas,
             count(*) FILTER (WHERE estado IN ('ABIERTA','EN_SEGUIMIENTO'))::int AS activas,
             count(*) FILTER (WHERE estado = 'ABIERTA')::int AS abiertas,
             count(*) FILTER (WHERE estado = 'EN_SEGUIMIENTO')::int AS en_seguimiento,
             max(fecha_deteccion) FILTER (WHERE tipo = 'ENFERMEDAD') AS ultima_enfermedad,
             max(fecha_deteccion) FILTER (WHERE tipo = 'PLAGA') AS ultima_plaga
        FROM (${base}) x GROUP BY ${clave}`;
    const lotes = await this.ds.query(agg('lote_id'));
    const plantas = loteId ? await this.ds.query(`${agg('planta_id')}`.replace(`FROM (${base})`, `FROM (${base} AND v.lote_id = $1)`), [loteId]) : [];
    return { lotes, plantas };
  }

  async detalle(afectacionId: number) {
    const filas = await this.ds.query(`${this.SELECT_AFECTACION} WHERE v.afectacion_id = $1`, [afectacionId]);
    if (!filas.length) throw new NotFoundException(`Afectación ${afectacionId} no encontrada`);
    return (await this.conEventos(filas))[0];
  }

  // ───────────────────────── internos ─────────────────────────

  private readonly SELECT_AFECTACION = `
    SELECT v.afectacion_id AS id, v.planta_id, pl.codigo_planta, v.lote_id, l.codigo_lote, l.nombre_lote,
           v.catalogo_id, c.tipo, c.codigo, c.nombre_comun AS nombre, c.nombre_cientifico, c.nivel_importancia,
           v.tarea_id, v.fecha_deteccion, v.severidad_inicial, v.severidad, v.observacion,
           v.registrado_por, trim(coalesce(u.nombres,'') || ' ' || coalesce(u.apellidos,'')) AS registrado_por_nombre,
           v.estado_registro, v.estado_afectacion AS estado, (v.estado_afectacion IN ('ABIERTA','EN_SEGUIMIENTO')) AS activa,
           v.tratamientos, v.ultimo_evento, v.ultimo_resultado, v.fecha_ultimo_evento, v.fecha_resolucion
      FROM v_fito_afectaciones_estado v
      JOIN plantas pl ON pl.id = v.planta_id
      JOIN lotes l ON l.id = v.lote_id
      LEFT JOIN fito_catalogo c ON c.id = v.catalogo_id
      LEFT JOIN usuarios u ON u.id = v.registrado_por`;

  private async conEventos(filas: any[]) {
    if (!filas.length) return filas;
    const ev = await this.ds.query(
      `SELECT e.id, e.afectacion_id, e.tipo_evento, e.fecha, e.severidad, e.resultado, e.tarea_id, e.insumo_id,
              i.nombre AS insumo, e.dosis::float AS dosis, e.dosis_unidad, e.observacion, e.estado, e.registrado_por, e.creado_en,
              e.uuid
         FROM fito_afectaciones e LEFT JOIN insumos i ON i.id = e.insumo_id
        WHERE e.afectacion_id = ANY($1) ORDER BY e.fecha, e.id`,
      [filas.map((f) => f.id)],
    );
    return filas.map((f) => ({ ...f, eventos: ev.filter((e: any) => e.afectacion_id === f.id).map(({ afectacion_id, ...r }: any) => r) }));
  }

  /**
   * uuid del evento (v13) e id_cliente (anterior) identifican el mismo envío: la app nueva manda los dos iguales y una
   * versión anterior solo id_cliente. Se guardan iguales; si llegan distintos es un error de la app.
   */
  private claves(dto: { id_cliente?: string; uuid?: string }): Claves {
    const a = dto.id_cliente?.toLowerCase();
    const b = dto.uuid?.toLowerCase();
    if (a && b && a !== b) throw new BadRequestException('El uuid del evento y el identificador del envío (id_cliente) deben ser iguales');
    const valor = b ?? a;
    return valor ? { idCliente: valor, uuid: valor } : { idCliente: null };
  }

  private async buscarDuplicado(c: Claves) {
    if (!c.idCliente) return null;
    const repo = this.ds.getRepository(FitoAfectacion);
    return (await repo.findOne({ where: { uuid: c.idCliente } })) ?? (await repo.findOne({ where: { idCliente: c.idCliente } }));
  }

  /**
   * Guarda en una transacción y devuelve el evento creado. Si dos envíos simultáneos traen el mismo uuid/id_cliente,
   * el índice único rechaza al segundo: es el mismo registro, no un error.
   */
  private async guardar(c: Claves, fn: (m: EntityManager) => Promise<FitoAfectacion>): Promise<FitoAfectacion> {
    try {
      return await this.ds.transaction(fn);
    } catch (e: any) {
      const dup = e?.code === '23505' ? await this.buscarDuplicado(c) : null;
      if (!dup) throw e;
      return dup;
    }
  }

  /**
   * La afectación completa (como antes) y, además, el evento guardado: la app necesita su `id` para subir las fotos al
   * ERP (`afectacion_evento_id`) y su `uuid` para la cola sin conexión. En la DETECCION el id del evento es el de la
   * afectación.
   */
  private async respuesta(e: FitoAfectacion, duplicado = false) {
    const af = await this.detalle(e.afectacionId ?? e.id);
    const evento = { id: e.id, uuid: e.uuid, tipo_evento: e.tipoEvento };
    return duplicado ? { ...af, evento, duplicado: true } : { ...af, evento };
  }

  /** Un tratamiento o seguimiento no puede ser de un día anterior a la detección (hora de Ecuador, UTC-5). */
  private fechaDeEvento(iso: string, det: { fecha: Date }): Date {
    const f = this.fecha(iso);
    const dia = (d: Date) => Math.floor((d.getTime() - 5 * 3600e3) / 86400e3);
    if (dia(f) < dia(new Date(det.fecha))) throw new BadRequestException('La fecha no puede ser anterior a la detección');
    return f;
  }

  private fecha(iso: string): Date {
    const d = new Date(iso);
    if (isNaN(d.getTime())) throw new BadRequestException('La fecha no es válida');
    if (d.getTime() > Date.now() + 24 * 3600 * 1000) throw new BadRequestException('La fecha no puede estar en el futuro');
    // INC-07: antes no había límite hacia el pasado (se aceptó el año 1900). El calendario de la app llega a un año atrás.
    if (d.getTime() < Date.now() - DIAS_ATRAS_MAX * 86400e3) {
      throw new BadRequestException(`La fecha no puede ser de hace más de ${DIAS_ATRAS_MAX} días`);
    }
    return d;
  }

  private async planta(id: number) {
    const r = await this.ds.query('SELECT id, lote_id, codigo_planta FROM plantas WHERE id = $1', [id]);
    if (!r.length) throw new BadRequestException(`La planta ${id} no existe`);
    return r[0] as { id: number; lote_id: number; codigo_planta: string };
  }

  /** Devuelve la DETECCION si se puede seguir registrando sobre ella. */
  private async deteccionActiva(afectacionId: number) {
    const r = await this.ds.query(
      `SELECT d.planta_id, d.lote_id, d.fecha, v.estado_afectacion FROM fito_afectaciones d
         JOIN v_fito_afectaciones_estado v ON v.afectacion_id = d.id
        WHERE d.id = $1 AND d.tipo_evento = 'DETECCION'`,
      [afectacionId],
    );
    if (!r.length) throw new NotFoundException(`La afectación ${afectacionId} no existe`);
    if (r[0].estado_afectacion === 'ANULADA') throw new ConflictException('La afectación está anulada');
    if (r[0].estado_afectacion === 'RESUELTA') throw new ConflictException('La afectación ya fue resuelta (controlada o descartada)');
    return r[0] as { planta_id: number; lote_id: number; fecha: Date };
  }

  /**
   * Dentro de la transacción: bloquea la fila de la DETECCION (FOR UPDATE) y vuelve a mirar el estado. Así dos envíos
   * simultáneos sobre la misma afectación (p. ej. un SEGUIMIENTO CONTROLADA y un TRATAMIENTO) no pueden pasar los dos la
   * comprobación previa: el segundo espera al primero y, si este la resolvió o la anuló, recibe 409.
   */
  private async bloquearActiva(m: EntityManager, afectacionId: number) {
    await m.query('SELECT id FROM fito_afectaciones WHERE id = $1 FOR UPDATE', [afectacionId]);
    const r = await m.query('SELECT estado_afectacion FROM v_fito_afectaciones_estado WHERE afectacion_id = $1', [afectacionId]);
    if (r[0]?.estado_afectacion === 'ANULADA') throw new ConflictException('La afectación está anulada');
    if (r[0]?.estado_afectacion === 'RESUELTA') throw new ConflictException('La afectación ya fue resuelta (controlada o descartada)');
  }

  /** La tarea debe existir para este usuario en el ERP, no estar cancelada y ser del mismo lote y de SANIDAD. */
  private async comprobarTarea(tareaId: number, auth: string, loteId: number) {
    const raw = await this.erp.obtenerTarea(tareaId, auth);
    if (!raw) throw new BadRequestException(`La labor ${tareaId} no existe o no es tuya`);
    const t = raw.tarea ?? raw.data ?? raw;
    const estado = String(t.estado ?? '').toUpperCase();
    if (estado === 'CANCELADA') throw new BadRequestException(`La labor ${tareaId} está cancelada`);
    const lote = t.lote_id ?? t.lote?.id;
    if (lote != null && Number(lote) !== loteId) throw new BadRequestException(`La labor ${tareaId} es de otro lote`);
    const app = t.app_registro ?? t.tipo?.app_registro ?? t.tipo_tarea?.app_registro;
    if (app != null && String(app).toUpperCase() !== 'SANIDAD') throw new BadRequestException(`La labor ${tareaId} no es una labor de Sanidad`);
  }

  private insertar(m: EntityManager, datos: Partial<FitoAfectacion>) {
    return m.save(m.create(FitoAfectacion, datos));
  }

  private auditar(m: EntityManager, usuarioId: number, accion: 'INSERT' | 'UPDATE', registroId: number, descripcion: string) {
    return m.query(
      `INSERT INTO auditoria (usuario_id, tabla_afectada, accion, registro_id, descripcion) VALUES ($1, 'fito_afectaciones', $2, $3, $4)`,
      [usuarioId, accion, registroId, descripcion.slice(0, 500)],
    );
  }
}
