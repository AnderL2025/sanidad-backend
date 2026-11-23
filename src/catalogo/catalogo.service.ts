import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { FitoCatalogo, TipoFito } from './entities/fito.entities';
import { FichaDto, NOMBRE_MIN } from './dto/catalogo.dto';
import { limpiarTexto } from '../common/validacion';
import { ENFERMEDADES } from './seed/enfermedades.seed';
import { PLAGAS } from './seed/plagas.seed';
import { IndiceFichas, faltantes, slug, tratamientosFaltantes } from './seed/sembrar';

/** Recorta textos (también invisibles y caracteres de control) y convierte "" en null (campo vacío = sin dato). */
function limpiar(dto: Record<string, any>): Record<string, any> {
  const o: Record<string, any> = {};
  for (const [k, v] of Object.entries(dto)) {
    if (v === undefined) continue;
    if (typeof v === 'string') {
      const t = limpiarTexto(v) as string;
      o[k] = t === '' ? null : t;
    } else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) {
      o[k] = [...new Set(v.map((x: string) => limpiarTexto(x) as string).filter((x: string) => x !== ''))];
    } else {
      o[k] = v;
    }
  }
  return o;
}

const NOMBRE: Record<TipoFito, string> = { ENFERMEDAD: 'Enfermedad', PLAGA: 'Plaga', TRATAMIENTO: 'Tratamiento' };

@Injectable()
export class CatalogoService implements OnModuleInit {
  private readonly log = new Logger('Catalogo');

  constructor(@InjectRepository(FitoCatalogo) private readonly repo: Repository<FitoCatalogo>) {}

  /**
   * Carga por (tipo, codigo) las fichas de la KB validada que falten, en una sola transacción.
   * No modifica las que ya están ni reactiva las inactivas: lo editado desde la app se respeta.
   */
  async onModuleInit() {
    try {
      await this.repo.manager.transaction(async (m) => {
        const repo = m.getRepository(FitoCatalogo);
        const existentes = await repo.find({ select: { id: true, tipo: true, codigo: true, nombreComun: true } });
        const indice = new IndiceFichas(existentes);

        const ficha = (tipo: TipoFito, x: (typeof ENFERMEDADES)[number] | (typeof PLAGAS)[number]) =>
          repo.create({
            tipo, codigo: x.id, nombreComun: x.nombreComun, nombreCientifico: x.nombreCientifico,
            clasificacion: x.clasificacion, nivelImportancia: x.nivelImportancia,
            sintomas: x.sintomas, organosAfectados: x.organosAfectados, condicionesFavorables: x.condicionesFavorables,
          });
        const enfs = await repo.save(faltantes('ENFERMEDAD', ENFERMEDADES, indice).map((e) => ficha('ENFERMEDAD', e)));
        const plagas = await repo.save(faltantes('PLAGA', PLAGAS, indice).map((p) => ficha('PLAGA', p)));
        [...enfs, ...plagas].forEach((f) => indice.agregar(f));

        const trats = await repo.save(
          tratamientosFaltantes([{ tipo: 'ENFERMEDAD', semillas: ENFERMEDADES }, { tipo: 'PLAGA', semillas: PLAGAS }], indice).map((t) =>
            repo.create({ tipo: 'TRATAMIENTO', codigo: t.codigo, nombreComun: t.nombre, clasificacion: 'Producto fitosanitario', relacionados: t.relacionados }),
          ),
        );
        const nuevas = enfs.length + plagas.length + trats.length;
        this.log.log(`Catálogo: había ${existentes.length} fichas, se cargaron ${nuevas} (${enfs.length} enfermedades, ${plagas.length} plagas, ${trats.length} tratamientos); ahora hay ${existentes.length + nuevas}`);
      });
    } catch (e) {
      this.log.error(`No se pudo cargar el catálogo: ${(e as Error).message}`);
    }
  }

  /** Lista ordenada por nombre. [q] filtra por nombre común/científico; [limite] acota (máx. 200). */
  listar(tipo: TipoFito, incluirInactivos = false, q?: string, limite?: number) {
    const qb = this.repo.createQueryBuilder('f').where('f.tipo = :tipo', { tipo });
    if (!incluirInactivos) qb.andWhere("f.estado = 'ACTIVO'");
    const texto = q?.trim();
    if (texto) {
      const patron = `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      qb.andWhere('(f.nombreComun ILIKE :q OR f.nombreCientifico ILIKE :q)', { q: patron });
    }
    qb.orderBy('f.nombreComun', 'ASC');
    if (limite && limite > 0) qb.take(Math.min(limite, 200));
    return qb.getMany();
  }

  async obtener(tipo: TipoFito, id: number) {
    const f = await this.repo.findOne({ where: { id, tipo } });
    if (!f) throw new NotFoundException(`${NOMBRE[tipo]} ${id} no encontrado/a`);
    return f;
  }

  /** Tratamientos que aplican a una enfermedad o plaga. */
  tratamientosDe(idRelacionado: number) {
    return this.repo
      .createQueryBuilder('t')
      .where("t.tipo = 'TRATAMIENTO' AND t.estado = 'ACTIVO' AND :id = ANY(t.relacionados)", { id: idRelacionado })
      .orderBy('t.nombre_comun')
      .getMany();
  }

  /** Deja constancia en la tabla compartida 'auditoria' (quién, qué, cuándo). */
  private async auditar(manager: EntityManager, usuarioId: number, accion: 'INSERT' | 'UPDATE', registroId: number, descripcion: string) {
    await manager.query(
      `INSERT INTO auditoria (usuario_id, tabla_afectada, accion, registro_id, descripcion) VALUES ($1, 'fito_catalogo', $2, $3, $4)`,
      [usuarioId, accion, registroId, descripcion.slice(0, 500)],
    );
  }

  /** Valida referencias para que un dato inválido dé 400 y no un error 500 de la BD. */
  private async validarReferencias(tipo: TipoFito, d: Record<string, any>) {
    if (tipo !== 'TRATAMIENTO') {
      delete d.relacionados; // solo los tratamientos se vinculan a enfermedades/plagas
      delete d.insumoId;
      return;
    }
    if (Array.isArray(d.relacionados) && d.relacionados.length) {
      const ids = [...new Set(d.relacionados as number[])];
      const n = await this.repo
        .createQueryBuilder('f')
        .where('f.id IN (:...ids)', { ids })
        .andWhere("f.tipo IN ('ENFERMEDAD','PLAGA')")
        .getCount();
      if (n !== ids.length) throw new BadRequestException('Los relacionados incluyen enfermedades o plagas que no existen');
      d.relacionados = ids;
    }
    if (d.insumoId != null) {
      const r = await this.repo.manager.query('SELECT 1 FROM insumos WHERE id = $1', [d.insumoId]);
      if (!r.length) throw new BadRequestException(`El insumo ${d.insumoId} no existe`);
    }
  }

  async crear(tipo: TipoFito, dto: FichaDto, usuarioId: number) {
    const d = limpiar(dto);
    if (!d.nombreComun) throw new BadRequestException('El nombre común es obligatorio');
    if (d.nombreComun.length < NOMBRE_MIN) throw new BadRequestException(`El nombre común debe tener al menos ${NOMBRE_MIN} caracteres`);
    // El código cabe en varchar(100): un nombre de 200 caracteres daba un error de la BD.
    const codigo: string = (d.codigo ? slug(d.codigo) : slug(d.nombreComun)).slice(0, 100);
    if (!codigo) throw new BadRequestException('El nombre debe contener letras o números');
    const existente = await this.repo.findOne({ where: { tipo, codigo } });
    if (existente && existente.estado === 'ACTIVO') {
      throw new ConflictException(`Ya existe ${NOMBRE[tipo]} con código "${codigo}"`);
    }
    await this.validarReferencias(tipo, d);
    delete d.id;
    return this.repo.manager.transaction(async (m) => {
      // Si había una ficha eliminada con el mismo código, se reutiliza (reactivada con los datos nuevos).
      const base = existente ?? m.create(FitoCatalogo, { tipo, codigo });
      if (existente) {
        // Ficha reutilizada: lo que no se envíe ahora no conserva datos de la versión eliminada.
        for (const k of ['nombreCientifico', 'clasificacion', 'nivelImportancia', 'descripcion', 'ingredienteActivo', 'dosis', 'modoUso'] as const) (base as any)[k] = null;
        base.sintomas = []; base.organosAfectados = []; base.condicionesFavorables = []; base.relacionados = [];
      }
      Object.assign(base, d, { tipo, codigo, estado: 'ACTIVO' });
      const f = await m.save(base);
      await this.auditar(m, usuarioId, existente ? 'UPDATE' : 'INSERT', f.id, `Alta de ${NOMBRE[tipo].toLowerCase()} en catálogo: ${f.nombreComun}`);
      return f;
    });
  }

  async editar(tipo: TipoFito, id: number, dto: FichaDto, usuarioId: number) {
    const f = await this.obtener(tipo, id);
    const d = limpiar(dto);
    // El código identifica la ficha en los registros históricos: no se cambia.
    if (d.codigo && d.codigo !== f.codigo) {
      throw new BadRequestException('El código no se puede modificar porque los registros históricos lo usan');
    }
    delete d.codigo;
    delete d.id;
    if ('nombreComun' in d && !d.nombreComun) throw new BadRequestException('El nombre común no puede quedar vacío');
    if (d.nombreComun && d.nombreComun.length < NOMBRE_MIN) throw new BadRequestException(`El nombre común debe tener al menos ${NOMBRE_MIN} caracteres`);
    await this.validarReferencias(tipo, d);
    Object.assign(f, d);
    return this.repo.manager.transaction(async (m) => {
      const g = await m.save(f);
      await this.auditar(m, usuarioId, 'UPDATE', g.id, `Edición de ${NOMBRE[tipo].toLowerCase()} en catálogo: ${g.nombreComun}`);
      return g;
    });
  }

  /**
   * "Eliminar": la ficha queda INACTIVA en la BD (no se borra la fila) y deja de mostrarse
   * en la app. Así el historial de registros que la usan nunca pierde su referencia.
   */
  async eliminar(tipo: TipoFito, id: number, usuarioId: number) {
    const f = await this.obtener(tipo, id);
    if (f.estado === 'INACTIVO') return { mensaje: `${NOMBRE[tipo]} ya estaba eliminado/a`, id };
    f.estado = 'INACTIVO';
    await this.repo.manager.transaction(async (m) => {
      await m.save(f);
      await this.auditar(m, usuarioId, 'UPDATE', f.id, `Eliminación (inactivación) de ${NOMBRE[tipo].toLowerCase()} del catálogo: ${f.nombreComun}`);
    });
    return { mensaje: `${NOMBRE[tipo]} eliminado/a`, id };
  }

  // ---- usados por el registro de afectaciones (enfermedades y plagas comparten la lógica) ----
  buscarActivoPorCodigo(tipo: TipoFito, codigo: string) {
    return this.repo.findOne({ where: { tipo, codigo, estado: 'ACTIVO' } });
  }
  listarCodigosActivos(tipo: TipoFito) {
    return this.repo.find({ where: { tipo, estado: 'ACTIVO' }, select: { codigo: true, nombreComun: true } });
  }
  /** Datos de todas las fichas del tipo (activas o no) por código, para armar el historial. */
  async fichasPorTipo(tipo: TipoFito): Promise<Map<string, { nombreComun: string; nombreCientifico: string | null; nivelImportancia: string | null }>> {
    const all = await this.repo.find({
      where: { tipo },
      select: { codigo: true, nombreComun: true, nombreCientifico: true, nivelImportancia: true },
    });
    return new Map(all.map((e) => [e.codigo, { nombreComun: e.nombreComun, nombreCientifico: e.nombreCientifico ?? null, nivelImportancia: e.nivelImportancia ?? null }]));
  }
}
