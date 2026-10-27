import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AfectacionesService } from '../afectaciones/afectaciones.service';
import { ContextoLoteDto } from './dto/contexto-lote.dto';

@Injectable()
export class FitosanitarioService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly afectaciones: AfectacionesService,
  ) {}

  /**
   * Contexto operativo de un lote para el chatbot: identidad del lote y su bitácora fitosanitaria.
   * Solo recopila datos; no interpreta ni diagnostica (11_RESTRICCIONES.md). Los sensores ya no
   * forman parte de Sanidad (los gestiona otro módulo del ERP).
   */
  async obtenerContexto(loteId: number, limite = 10): Promise<ContextoLoteDto> {
    const r = await this.ds.query('SELECT id, codigo_lote, nombre_lote, estado FROM lotes WHERE id = $1', [loteId]);
    if (!r.length) throw new NotFoundException(`Lote ${loteId} no encontrado`);
    const lista = await this.afectaciones.listar({ lote_id: loteId, limite });
    return {
      lote: { id: r[0].id, codigoLote: r[0].codigo_lote, nombreLote: r[0].nombre_lote, estado: String(r[0].estado) },
      afectaciones: lista.map((a: any) => ({
        id: a.id, planta: a.codigo_planta, tipo: a.tipo, nombre: a.nombre, severidad: a.severidad, estado: a.estado,
        fechaDeteccion: a.fecha_deteccion, tratamientos: a.tratamientos, ultimoResultado: a.ultimo_resultado,
      })),
      generadoEn: new Date(),
    };
  }
}
