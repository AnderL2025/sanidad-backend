import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { FitoCatalogo, TipoFito } from './entities/fito.entities';
import { FichaDto } from './dto/catalogo.dto';
import { EnfermedadesService } from '../enfermedades/enfermedades.service';
import { PlagasService } from '../plagas/plagas.service';

const slug = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const NOMBRE: Record<TipoFito, string> = { ENFERMEDAD: 'Enfermedad', PLAGA: 'Plaga', TRATAMIENTO: 'Tratamiento' };

@Injectable()
export class CatalogoService implements OnModuleInit {
  private readonly log = new Logger('Catalogo');

  constructor(@InjectRepository(FitoCatalogo) private readonly repo: Repository<FitoCatalogo>) {}

  /** Carga inicial única con la KB validada. Después todo se edita desde la app. */
  async onModuleInit() {
    try {
      if ((await this.repo.count()) > 0) return;
      const enfs = new EnfermedadesService().findAll();
      const plagas = new PlagasService().findAll();
      const ficha = (tipo: TipoFito, x: any) =>
        this.repo.create({
          tipo, codigo: x.id, nombreComun: x.nombreComun, nombreCientifico: x.nombreCientifico,
          clasificacion: x.clasificacion, nivelImportancia: x.nivelImportancia,
          sintomas: x.sintomas, organosAfectados: x.organosAfectados, condicionesFavorables: x.condicionesFavorables,
        });
      const enfDb = await this.repo.save(enfs.map((e) => ficha('ENFERMEDAD', e)));
      const plagaDb = await this.repo.save(plagas.map((p) => ficha('PLAGA', p)));

      const trat = new Map<string, FitoCatalogo>();
      const vincular = (nombres: string[], idRelacionado: number) => {
        for (const n of nombres) {
          let t = trat.get(n);
          if (!t) {
            t = this.repo.create({ tipo: 'TRATAMIENTO', codigo: slug(n), nombreComun: n, clasificacion: 'Producto fitosanitario', relacionados: [] });
            trat.set(n, t);
          }
          t.relacionados.push(idRelacionado);
        }
      };
      enfs.forEach((e) => vincular(e.productosAsociados, enfDb.find((x) => x.codigo === e.id)!.id));
      plagas.forEach((p) => vincular(p.productosAsociados, plagaDb.find((x) => x.codigo === p.id)!.id));
      await this.repo.save([...trat.values()]);
      this.log.log(`Catálogo inicial cargado: ${enfDb.length} enfermedades, ${plagaDb.length} plagas, ${trat.size} tratamientos`);
    } catch (e) {
      this.log.error(`No se pudo cargar el catálogo inicial (¿ejecutaste 01_catalogo_fitosanitario.sql?): ${(e as Error).message}`);
    }
  }

  listar(tipo: TipoFito, incluirInactivos = false) {
    return this.repo.find({ where: incluirInactivos ? { tipo } : { tipo, estado: 'ACTIVO' }, order: { nombreComun: 'ASC' } });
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

  async crear(tipo: TipoFito, dto: FichaDto, usuarioId: number) {
    if (!dto.nombreComun?.trim()) throw new BadRequestException('nombreComun es obligatorio');
    const codigo = dto.codigo?.trim() || slug(dto.nombreComun);
    if (await this.repo.findOne({ where: { tipo, codigo } })) throw new ConflictException(`Ya existe ${NOMBRE[tipo]} con código "${codigo}"`);
    return this.repo.manager.transaction(async (m) => {
      const f = await m.save(m.create(FitoCatalogo, { ...dto, tipo, codigo }));
      await this.auditar(m, usuarioId, 'INSERT', f.id, `Alta de ${NOMBRE[tipo].toLowerCase()} en catálogo: ${f.nombreComun}`);
      return f;
    });
  }

  async editar(tipo: TipoFito, id: number, dto: FichaDto, usuarioId: number) {
    const f = await this.obtener(tipo, id);
    if (dto.codigo && dto.codigo !== f.codigo && (await this.repo.findOne({ where: { tipo, codigo: dto.codigo } })))
      throw new ConflictException(`Ya existe ${NOMBRE[tipo]} con código "${dto.codigo}"`);
    Object.assign(f, dto);
    return this.repo.manager.transaction(async (m) => {
      const g = await m.save(f);
      await this.auditar(m, usuarioId, 'UPDATE', g.id, `Edición de ${NOMBRE[tipo].toLowerCase()} en catálogo: ${g.nombreComun}`);
      return g;
    });
  }

  async desactivar(tipo: TipoFito, id: number, usuarioId: number) {
    const f = await this.obtener(tipo, id);
    f.estado = 'INACTIVO';
    await this.repo.manager.transaction(async (m) => {
      await m.save(f);
      await this.auditar(m, usuarioId, 'UPDATE', f.id, `Desactivación de ${NOMBRE[tipo].toLowerCase()} en catálogo: ${f.nombreComun}`);
    });
    return { mensaje: `${NOMBRE[tipo]} desactivado/a` };
  }

  // ---- usados por Registrar Afectación (misma firma que antes) ----
  buscarEnfermedadActivaPorCodigo(codigo: string) {
    return this.repo.findOne({ where: { tipo: 'ENFERMEDAD', codigo, estado: 'ACTIVO' } });
  }
  listarCodigosEnfermedadesActivas() {
    return this.repo.find({ where: { tipo: 'ENFERMEDAD', estado: 'ACTIVO' }, select: { codigo: true, nombreComun: true } });
  }
  async nombresEnfermedades(): Promise<Map<string, string>> {
    const all = await this.repo.find({ where: { tipo: 'ENFERMEDAD' }, select: { codigo: true, nombreComun: true } });
    return new Map(all.map((e) => [e.codigo, e.nombreComun]));
  }
}
