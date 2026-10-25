import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Planta } from '../plantas/entities/planta.entity';
import { Lote } from '../lotes/entities/lote.entity';
import { Usuario } from '../usuarios/entities/usuario.entity';
import { Tarea, EstadoTarea } from '../actividades/entities/tarea.entity';
import { Registro, EstadoRegistro } from '../actividades/entities/registro.entity';
import { TipoTarea, EstadoTipoTarea } from '../actividades/entities/tipo-tarea.entity';
import { CatalogoService } from '../catalogo/catalogo.service';
import { CONFIG_AFECTACION, TipoAfectacion } from './afectaciones.constants';

/** Datos ya normalizados que necesita el servicio (los DTO de enfermedad y plaga se convierten a esto). */
export interface NuevaAfectacion {
  loteId: number;
  plantaId: number;
  codigo: string;
  fechaDeteccion: string;
  observacion: string;
  usuarioId: number;
}

export interface Afectacion {
  [clave: string]: unknown;
  tareaId: number;
  registroId: number;
  loteId: number;
  plantaId: number | null;
  codigoPlanta: string | null;
  fechaDeteccion: string | null;
  observacion: string | null;
  usuarioId: number;
  estadoRegistro: string;
  codigoLote: string | null;
  nombreLote: string | null;
  nombreCientifico: string | null;
  nivelImportancia: string | null;
  registradoPor: string | null;
}

@Injectable()
export class AfectacionesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly catalogo: CatalogoService,
    @InjectRepository(Planta) private readonly plantaRepo: Repository<Planta>,
    @InjectRepository(Lote) private readonly loteRepo: Repository<Lote>,
    @InjectRepository(Usuario) private readonly usuarioRepo: Repository<Usuario>,
    @InjectRepository(TipoTarea) private readonly tipoTareaRepo: Repository<TipoTarea>,
    @InjectRepository(Registro) private readonly registroRepo: Repository<Registro>,
  ) {}

  async registrar(tipoAfectacion: TipoAfectacion, dto: NuevaAfectacion) {
    const cfg = CONFIG_AFECTACION[tipoAfectacion];
    this.validarFecha(dto.fechaDeteccion);

    // La ficha se valida contra el catálogo editable (fito_catalogo)
    const enfermedad = await this.catalogo.buscarActivoPorCodigo(tipoAfectacion, dto.codigo);
    if (!enfermedad) {
      const validas = (await this.catalogo.listarCodigosActivos(tipoAfectacion)).map((e) => e.codigo).join(', ');
      throw new BadRequestException(`${cfg.etiqueta[0].toUpperCase()}${cfg.etiqueta.slice(1)} "${dto.codigo}" no existe o está inactiva en el catálogo. Válidas: ${validas}`);
    }

    const planta = await this.plantaRepo.findOne({ where: { id: dto.plantaId } });
    if (!planta) throw new NotFoundException(`Planta ${dto.plantaId} no encontrada`);
    if (planta.loteId !== dto.loteId) {
      throw new BadRequestException(
        `La planta ${dto.plantaId} no pertenece al lote ${dto.loteId} (pertenece al lote ${planta.loteId})`,
      );
    }

    const usuario = await this.usuarioRepo.findOne({ where: { id: dto.usuarioId } });
    if (!usuario || !usuario.activo) {
      throw new BadRequestException(`Usuario ${dto.usuarioId} no existe o está inactivo`);
    }

    const tipo = await this.tipoTareaRepo.findOne({
      where: { nombreTarea: cfg.tipoTarea, estado: EstadoTipoTarea.ACTIVO },
    });
    if (!tipo) {
      throw new ConflictException(
        `No existe el tipo de tarea "${cfg.tipoTarea}" en tipos_tarea. Debe crearse (y coordinarse con el equipo) antes de registrar.`,
      );
    }

    // Un mismo evento (planta + enfermedad/plaga + fecha) se registra una sola vez, sin importar quién lo
    // reporte. La verificación y el alta van juntas en una transacción con un candado, para que dos
    // envíos simultáneos tampoco creen duplicados.
    const resultado = await this.dataSource.transaction(async (manager): Promise<{ previo: Registro } | { tarea: Tarea; registro: Registro }> => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `afectacion:${tipo.id}:${dto.plantaId}:${enfermedad.codigo}:${dto.fechaDeteccion}`,
      ]);
      const previo = await manager
        .createQueryBuilder(Registro, 'registro')
        .innerJoinAndSelect('registro.tarea', 'tarea')
        .leftJoinAndSelect('tarea.usuario', 'usuario')
        .where('tarea.tipoTareaId = :tipo', { tipo: tipo.id })
        .andWhere('tarea.plantaId = :planta', { planta: dto.plantaId })
        .andWhere('registro.texto1 = :cod AND registro.fecha1 = :fecha', { cod: enfermedad.codigo, fecha: dto.fechaDeteccion })
        .andWhere('registro.estado != :anulado', { anulado: EstadoRegistro.ANULADO })
        .getOne();
      if (previo) return { previo };

      const nuevaTarea = await manager.save(
        manager.create(Tarea, {
          loteId: dto.loteId,
          plantaId: dto.plantaId,
          usuarioId: dto.usuarioId,
          tipoTareaId: tipo.id,
          fechaInicio: dto.fechaDeteccion,
          fechaFin: dto.fechaDeteccion,
          estado: EstadoTarea.FINALIZADA,
          observacion: dto.observacion.slice(0, 200),
        }),
      );
      const nuevoRegistro = await manager.save(
        manager.create(Registro, {
          tareaId: nuevaTarea.id,
          texto1: enfermedad.codigo,
          fecha1: dto.fechaDeteccion,
          descripcion: dto.observacion,
          estado: EstadoRegistro.REGISTRADO,
        }),
      );
      return { tarea: nuevaTarea, registro: nuevoRegistro };
    });

    if ('previo' in resultado) {
      const previo: Registro = resultado.previo;
      if (previo.tarea.usuarioId !== dto.usuarioId) {
        // Otro usuario ya reportó este mismo evento: no se duplica y se le dice quién lo registró.
        const u = previo.tarea.usuario;
        const quien = u ? `${u.nombres ?? ''} ${u.apellidos ?? ''}`.trim() : `el usuario ${previo.tarea.usuarioId}`;
        throw new ConflictException(
          `Ya existe un registro de ${enfermedad.nombreComun} en la planta ${planta.codigoPlanta} con fecha ${dto.fechaDeteccion}, registrado por ${quien}.`,
        );
      }
      // Mismo usuario reenviando (sincronización offline): se devuelve el existente.
      return {
        mensaje: 'La afectación ya estaba registrada (no se duplicó)',
        duplicado: true,
        data: {
          tareaId: previo.tareaId,
          registroId: previo.id,
          loteId: dto.loteId,
          plantaId: dto.plantaId,
          codigoPlanta: planta.codigoPlanta,
          [cfg.claveId]: enfermedad.codigo,
          [cfg.claveNombre]: enfermedad.nombreComun,
          fechaDeteccion: dto.fechaDeteccion,
          observacion: previo.descripcion,
          usuarioId: dto.usuarioId,
        },
      };
    }
    const { tarea, registro } = resultado;

    return {
      mensaje: `Afectación por ${cfg.etiqueta} registrada correctamente`,
      data: {
        tareaId: tarea.id,
        registroId: registro.id,
        loteId: dto.loteId,
        plantaId: dto.plantaId,
        codigoPlanta: planta.codigoPlanta,
        [cfg.claveId]: enfermedad.codigo,
        [cfg.claveNombre]: enfermedad.nombreComun,
        fechaDeteccion: dto.fechaDeteccion,
        observacion: dto.observacion,
        usuarioId: dto.usuarioId,
      },
    };
  }

  async listarPorPlanta(tipoAfectacion: TipoAfectacion, plantaId: number): Promise<Afectacion[]> {
    const planta = await this.plantaRepo.findOne({ where: { id: plantaId } });
    if (!planta) throw new NotFoundException(`Planta ${plantaId} no encontrada`);
    return this.consultar(tipoAfectacion, 'tarea.plantaId = :id', { id: plantaId });
  }

  async listarPorLote(tipoAfectacion: TipoAfectacion, loteId: number): Promise<Afectacion[]> {
    const lote = await this.loteRepo.findOne({ where: { id: loteId } });
    if (!lote) throw new NotFoundException(`Lote ${loteId} no encontrado`);
    return this.consultar(tipoAfectacion, 'tarea.loteId = :id', { id: loteId });
  }

  private async consultar(tipoAfectacion: TipoAfectacion, condicion: string, params: Record<string, number>): Promise<Afectacion[]> {
    const cfg = CONFIG_AFECTACION[tipoAfectacion];
    const registros = await this.registroRepo
      .createQueryBuilder('registro')
      .innerJoinAndSelect('registro.tarea', 'tarea')
      .innerJoinAndSelect('tarea.tipoTarea', 'tipo')
      .leftJoinAndSelect('tarea.planta', 'planta')
      .leftJoinAndSelect('tarea.lote', 'lote')
      .leftJoinAndSelect('tarea.usuario', 'usuario')
      .where('tipo.nombreTarea = :tipo', { tipo: cfg.tipoTarea })
      .andWhere(condicion, params)
      .andWhere('registro.estado != :anulado', { anulado: EstadoRegistro.ANULADO })
      .orderBy('registro.fecha1', 'DESC')
      .addOrderBy('registro.id', 'DESC')
      .getMany();

    const catalogo = await this.catalogo.fichasPorTipo(tipoAfectacion);

    return registros.map((r) => ({
      tareaId: r.tarea.id,
      registroId: r.id,
      loteId: r.tarea.loteId,
      plantaId: r.tarea.plantaId,
      codigoPlanta: r.tarea.planta?.codigoPlanta ?? null,
      [cfg.claveId]: r.texto1,
      [cfg.claveNombre]: r.texto1 ? (catalogo.get(r.texto1)?.nombreComun ?? r.texto1) : null,
      nombreCientifico: r.texto1 ? (catalogo.get(r.texto1)?.nombreCientifico ?? null) : null,
      nivelImportancia: r.texto1 ? (catalogo.get(r.texto1)?.nivelImportancia ?? null) : null,
      codigoLote: r.tarea.lote?.codigoLote ?? null,
      nombreLote: r.tarea.lote?.nombreLote ?? null,
      registradoPor: r.tarea.usuario ? `${r.tarea.usuario.nombres ?? ''} ${r.tarea.usuario.apellidos ?? ''}`.trim() || null : null,
      fechaDeteccion: r.fecha1,
      observacion: r.descripcion,
      usuarioId: r.tarea.usuarioId,
      estadoRegistro: String(r.estado),
    }));
  }

  private validarFecha(fecha: string): void {
    const d = new Date(`${fecha}T00:00:00Z`);
    if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== fecha) {
      throw new BadRequestException(`fechaDeteccion "${fecha}" no es una fecha válida`);
    }
    const hoy = new Date();
    const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    if (fecha > hoyStr) {
      throw new BadRequestException('fechaDeteccion no puede ser una fecha futura');
    }
  }
}
