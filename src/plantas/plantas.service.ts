import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Planta, EstadoPlanta } from './entities/planta.entity';
import { CreatePlantaDto } from './dto/create-planta.dto';
import { UpdatePlantaDto } from './dto/update-planta.dto';
import { PaginationDto } from '../common/dto/pagination.dto';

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
    return { data, total };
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