import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tarea } from './entities/tarea.entity';
import { Registro } from './entities/registro.entity';
import { TipoTarea } from './entities/tipo-tarea.entity';
import { CreateTareaDto } from './dto/create-tarea.dto';
import { CreateRegistroDto } from './dto/create-registro.dto';
import { PaginationDto } from '../common/dto/pagination.dto';

@Injectable()
export class ActividadesService {
  constructor(
    @InjectRepository(Tarea)
    private readonly tareaRepository: Repository<Tarea>,
    @InjectRepository(Registro)
    private readonly registroRepository: Repository<Registro>,
    @InjectRepository(TipoTarea)
    private readonly tipoTareaRepository: Repository<TipoTarea>,
  ) {}

  async createTarea(dto: CreateTareaDto): Promise<Tarea> {
    const tarea = this.tareaRepository.create(dto);
    return this.tareaRepository.save(tarea);
  }

  async createRegistro(dto: CreateRegistroDto): Promise<Registro> {
    const tarea = await this.tareaRepository.findOne({ where: { id: dto.tareaId } });
    if (!tarea) {
      throw new NotFoundException(`Tarea ${dto.tareaId} no encontrada`);
    }
    const registro = this.registroRepository.create(dto);
    return this.registroRepository.save(registro);
  }

  async findTareasPorLote(loteId: number, pagination: PaginationDto) {
    const [data, total] = await this.tareaRepository.findAndCount({
      where: { loteId },
      relations: { tipoTarea: true, registros: true },
      order: { fechaInicio: 'DESC' },
      skip: pagination.skip,
      take: pagination.limit,
    });
    return { data, total };
  }

  async findTareaConDetalle(id: number): Promise<Tarea> {
    const tarea = await this.tareaRepository.findOne({
      where: { id },
      relations: { tipoTarea: true, registros: true, lote: true, planta: true },
    });
    if (!tarea) {
      throw new NotFoundException(`Tarea ${id} no encontrada`);
    }
    return tarea;
  }

  async findTiposTarea(): Promise<TipoTarea[]> {
    return this.tipoTareaRepository.find({ where: { estado: 'ACTIVO' as any } });
  }

  async contextoRecienteParaChatbot(loteId: number, limite = 10) {
    return this.tareaRepository.find({
      where: { loteId },
      relations: { tipoTarea: true, registros: true },
      order: { fechaInicio: 'DESC' },
      take: limite,
    });
  }
}