import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Lote } from './entities/lote.entity';
import { CreateLoteDto } from './dto/create-lote.dto';
import { UpdateLoteDto } from './dto/update-lote.dto';
import { PaginationDto } from '../common/dto/pagination.dto';
import { TIPO_TAREA_INSPECCION_ENFERMEDAD, TIPO_TAREA_INSPECCION_PLAGA } from '../afectaciones/afectaciones.constants';

@Injectable()
export class LotesService {
  constructor(
    @InjectRepository(Lote)
    private readonly loteRepository: Repository<Lote>,
  ) {}

  async create(dto: CreateLoteDto): Promise<Lote> {
    const existente = await this.loteRepository.findOne({
      where: { codigoLote: dto.codigoLote },
    });
    if (existente) {
      throw new ConflictException(`Ya existe un lote con código ${dto.codigoLote}`);
    }
    const lote = this.loteRepository.create(dto);
    return this.loteRepository.save(lote);
  }

  async findAll(pagination: PaginationDto): Promise<{ data: Lote[]; total: number }> {
    const [data, total] = await this.loteRepository.findAndCount({
      skip: pagination.skip,
      take: pagination.limit,
      order: { id: 'ASC' },
    });
    // Resumen por lote para la lista de la app (una sola consulta por métrica).
    const ids = data.map((l) => l.id);
    const plantas: any[] = ids.length
      ? await this.loteRepository.manager.query(
          `SELECT lote_id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE estado_planta = 'ENFERMA')::int AS enfermas
             FROM plantas WHERE lote_id = ANY($1) GROUP BY lote_id`,
          [ids],
        )
      : [];
    const regs: any[] = ids.length
      ? await this.loteRepository.manager.query(
          `SELECT t.lote_id, COUNT(*) FILTER (WHERE tt.nombre_tarea = $2)::int AS total, MAX(r.fecha_1) FILTER (WHERE tt.nombre_tarea = $2)::text AS ultima,
                  COUNT(*) FILTER (WHERE tt.nombre_tarea = $3)::int AS total_plagas, MAX(r.fecha_1) FILTER (WHERE tt.nombre_tarea = $3)::text AS ultima_plaga
             FROM registros r JOIN tareas t ON t.id = r.tarea_id JOIN tipos_tarea tt ON tt.id = t.tipo_tarea_id
            WHERE tt.nombre_tarea IN ($2, $3) AND r.estado <> 'ANULADO' AND t.lote_id = ANY($1) GROUP BY t.lote_id`,
          [ids, TIPO_TAREA_INSPECCION_ENFERMEDAD, TIPO_TAREA_INSPECCION_PLAGA],
        )
      : [];
    const out = data.map((l) => {
      const p = plantas.find((x) => x.lote_id === l.id);
      const g = regs.find((x) => x.lote_id === l.id);
      return Object.assign(l, {
        totalPlantas: p?.total ?? 0,
        plantasEnfermas: p?.enfermas ?? 0,
        totalRegistros: g?.total ?? 0,
        ultimoRegistro: g?.ultima ?? null,
        totalPlagas: g?.total_plagas ?? 0,
        ultimaPlaga: g?.ultima_plaga ?? null,
      });
    });
    return { data: out, total };
  }

  async findOne(id: number): Promise<Lote> {
    const lote = await this.loteRepository.findOne({ where: { id } });
    if (!lote) {
      throw new NotFoundException(`Lote ${id} no encontrado`);
    }
    return lote;
  }

  async update(id: number, dto: UpdateLoteDto): Promise<Lote> {
    const lote = await this.findOne(id);
    Object.assign(lote, dto);
    return this.loteRepository.save(lote);
  }

  // No hay delete físico: un lote con historial no debe eliminarse.
  // Se desactiva cambiando su estado, preservando la integridad del historial fitosanitario.
  async desactivar(id: number): Promise<Lote> {
    const lote = await this.findOne(id);
    lote.estado = 'INACTIVO' as any;
    return this.loteRepository.save(lote);
  }
}