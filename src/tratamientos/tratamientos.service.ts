import { Injectable } from '@nestjs/common';
import { EnfermedadesService } from '../enfermedades/enfermedades.service';
import { PlagasService } from '../plagas/plagas.service';

@Injectable()
export class TratamientosService {
  constructor(
    private readonly enfermedadesService: EnfermedadesService,
    private readonly plagasService: PlagasService,
  ) {}

  /**
   * Productos fitosanitarios asociados a una enfermedad, según la KB.
   * Regla 8, 8_REGLAS_PRODUCTOS.md: si hay varios productos, se muestran
   * todos, sin indicar que uno es mejor que otro.
   */
  productosParaEnfermedad(enfermedadId: string): string[] {
    const enfermedad = this.enfermedadesService.findById(enfermedadId);
    return enfermedad.productosAsociados;
  }

  productosParaPlaga(plagaId: string): string[] {
    const plaga = this.plagasService.findById(plagaId);
    return plaga.productosAsociados;
  }
}