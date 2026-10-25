import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Planta, EstadoPlanta } from './entities/planta.entity';
import { CreatePlantaDto } from './dto/create-planta.dto';
import { UpdatePlantaDto } from './dto/update-planta.dto';
import { PaginationDto } from '../common/dto/pagination.dto';
import { TIPO_TAREA_INSPECCION_ENFERMEDAD, TIPO_TAREA_INSPECCION_PLAGA } from '../afectaciones/afectaciones.constants';

@Injectable()
export class PlantasService {
  constructor(
    @InjectRepository(Planta)
    private readonly plantaRepository: Repository<Planta>,
  ) {}

  async create(dto: CreatePlantaDto): Promise<Planta> {
    const existente = await this.plantaRepository.findOne({
      where: { codigoPlanta: dto.codigoPlanta },
    });
    if (existente) {
      throw new ConflictException(`Ya existe una planta con código ${dto.codigoPlanta}`);
    }
    const planta = this.plantaRepository.create(dto);
    return this.plantaRepository.save(planta);
  }

  async findByLote(loteId: number, pagination: PaginationDto) {
    const [data, total] = await this.plantaRepository.findAndCount({
      where: { loteId },
      skip: pagination.skip,
      take: pagination.limit,
      order: { id: 'ASC' },
    });
    const ids = data.map((p) => p.id);
    const regs: any[] = ids.length
      ? await this.plantaRepository.manager.query(
          `SELECT t.planta_id, COUNT(*) FILTER (WHERE tt.nombre_tarea = $2)::int AS total, MAX(r.fecha_1) FILTER (WHERE tt.nombre_tarea = $2)::text AS ultima,
                  COUNT(*) FILTER (WHERE tt.nombre_tarea = $3)::int AS total_plagas, MAX(r.fecha_1) FILTER (WHERE tt.nombre_tarea = $3)::text AS ultima_plaga
             FROM registros r JOIN tareas t ON t.id = r.tarea_id JOIN tipos_tarea tt ON tt.id = t.tipo_tarea_id
            WHERE tt.nombre_tarea IN ($2, $3) AND r.estado <> 'ANULADO' AND t.planta_id = ANY($1) GROUP BY t.planta_id`,
          [ids, TIPO_TAREA_INSPECCION_ENFERMEDAD, TIPO_TAREA_INSPECCION_PLAGA],
        )
      : [];
    const out = data.map((p) => {
      const g = regs.find((x) => x.planta_id === p.id);
      return Object.assign(p, { totalRegistros: g?.total ?? 0, ultimoRegistro: g?.ultima ?? null, totalPlagas: g?.total_plagas ?? 0, ultimaPlaga: g?.ultima_plaga ?? null });
    });
    return { data: out, total };
  }

  async findOne(id: number): Promise<Planta> {
    const planta = await this.plantaRepository.findOne({
      where: { id },
      relations: { lote: true },
    });
    if (!planta) {
      throw new NotFoundException(`Planta ${id} no encontrada`);
    }
    return planta;
  }

  async update(id: number, dto: UpdatePlantaDto): Promise<Planta> {
    const planta = await this.findOne(id);
    Object.assign(planta, dto);
    return this.plantaRepository.save(planta);
  }

  /**
   * Marca una planta como ENFERMA. No confirma diagnóstico por sí sola:
   * ese estado lo fija un usuario tras una inspección, conforme a
   * 11_RESTRICCIONES.md (el chatbot nunca diagnostica ni modifica registros).
   */
  async marcarEstado(id: number, estado: EstadoPlanta): Promise<Planta> {
    const planta = await this.findOne(id);
    planta.estadoPlanta = estado;
    return this.plantaRepository.save(planta);
  }
}