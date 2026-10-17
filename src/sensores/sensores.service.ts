import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { Sensor } from './entities/sensor.entity';
import { Lectura } from './entities/lectura.entity';
import { Dispositivo } from './entities/dispositivo.entity';
import { QueryLecturasDto } from './dto/query-lecturas.dto';

export interface CondicionAmbiental {
  sensorId: number;
  tipo: string | null;
  unidad: string | null;
  umbralMin: number | null;
  umbralMax: number | null;
  ultimoValor: number | null;
  fechaLectura: Date | null;
}

@Injectable()
export class SensoresService {
  constructor(
    @InjectRepository(Sensor)
    private readonly sensorRepository: Repository<Sensor>,
    @InjectRepository(Lectura)
    private readonly lecturaRepository: Repository<Lectura>,
    @InjectRepository(Dispositivo)
    private readonly dispositivoRepository: Repository<Dispositivo>,
  ) {}

  async condicionesActualesPorLote(loteId: number): Promise<CondicionAmbiental[]> {
    const dispositivos = await this.dispositivoRepository.find({
      where: { loteId, activo: true },
      relations: { sensores: true },
    });

    if (dispositivos.length === 0) {
      return [];
    }

    const sensorIds: number[] = dispositivos.flatMap((d) =>
      (d.sensores ?? []).map((s) => s.id),
    );
    if (sensorIds.length === 0) return [];

    const resultados: CondicionAmbiental[] = await Promise.all(
      sensorIds.map(async (sensorId): Promise<CondicionAmbiental> => {
        const sensor = await this.sensorRepository.findOne({ where: { id: sensorId } });
        const ultimaLectura = await this.lecturaRepository.findOne({
          where: { sensorId },
          order: { fechaRegistro: 'DESC' },
        });
        return {
          sensorId,
          tipo: sensor?.tipo ?? null,
          unidad: sensor?.unidad ?? null,
          umbralMin: sensor?.umbralMin ?? null,
          umbralMax: sensor?.umbralMax ?? null,
          ultimoValor: ultimaLectura?.valor ?? null,
          fechaLectura: ultimaLectura?.fechaRegistro ?? null,
        };
      }),
    );

    return resultados;
  }

  async historialLecturas(sensorId: number, query: QueryLecturasDto): Promise<Lectura[]> {
    const sensor = await this.sensorRepository.findOne({ where: { id: sensorId } });
    if (!sensor) {
      throw new NotFoundException(`Sensor ${sensorId} no encontrado`);
    }

    const where: any = { sensorId };
    if (query.desde && query.hasta) {
      where.fechaRegistro = Between(new Date(query.desde), new Date(query.hasta));
    } else if (query.desde) {
      where.fechaRegistro = MoreThanOrEqual(new Date(query.desde));
    } else if (query.hasta) {
      where.fechaRegistro = LessThanOrEqual(new Date(query.hasta));
    }

    return this.lecturaRepository.find({
      where,
      order: { fechaRegistro: 'DESC' },
      take: query.limit,
    });
  }

  async findSensoresPorDispositivo(dispositivoId: number): Promise<Sensor[]> {
    return this.sensorRepository.find({ where: { dispositivoId } });
  }
}