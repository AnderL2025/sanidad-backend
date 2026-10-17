import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Lote } from './entities/lote.entity';
import { CreateLoteDto } from './dto/create-lote.dto';
import { UpdateLoteDto } from './dto/update-lote.dto';
import { PaginationDto } from '../common/dto/pagination.dto';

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
    return { data, total };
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