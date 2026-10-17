import { Injectable, NotFoundException } from '@nestjs/common';
import { LotesService } from '../lotes/lotes.service';
import { SensoresService } from '../sensores/sensores.service';
import { ActividadesService } from '../actividades/actividades.service';
import { ContextoLoteDto } from './dto/contexto-lote.dto';

@Injectable()
export class FitosanitarioService {
  constructor(
    private readonly lotesService: LotesService,
    private readonly sensoresService: SensoresService,
    private readonly actividadesService: ActividadesService,
  ) {}

  /**
   * Arma el contexto operativo completo de un lote: identidad del lote,
   * condiciones ambientales actuales y actividades recientes.
   *
   * Este es el ÚNICO punto de la aplicación que combina las tres fuentes
   * operativas antes de entregarlas al chatbot. El chatbot NUNCA consulta
   * PostgreSQL directamente (1_IDENTIDAD.md); recibe este objeto ya armado
   * y lo combina con la Base de Conocimientos (KB) vía RAG para responder.
   *
   * Este método NO interpreta ni diagnostica nada — solo recopila datos
   * crudos. La interpretación técnica (¿esto es riesgo de antracnosis?)
   * es responsabilidad exclusiva del chatbot usando la KB (11_RESTRICCIONES.md).
   */
  async obtenerContexto(loteId: number, limiteActividades = 10): Promise<ContextoLoteDto> {
    const lote = await this.lotesService.findOne(loteId);
    if (!lote) {
      throw new NotFoundException(`Lote ${loteId} no encontrado`);
    }

    const [condiciones, actividades] = await Promise.all([
      this.sensoresService.condicionesActualesPorLote(loteId),
      this.actividadesService.contextoRecienteParaChatbot(loteId, limiteActividades),
    ]);

    return {
      lote: {
        id: lote.id,
        codigoLote: lote.codigoLote,
        nombreLote: lote.nombreLote,
        ubicacion: lote.ubicacion ?? null,
        estado: String(lote.estado),
      },
      condicionesAmbientales: condiciones.map((c) => ({
        sensorId: c.sensorId,
        tipo: c.tipo,
        unidad: c.unidad,
        umbralMin: c.umbralMin,
        umbralMax: c.umbralMax,
        ultimoValor: c.ultimoValor,
        fechaLectura: c.fechaLectura,
      })),
      actividadesRecientes: actividades.map((tarea) => ({
        id: tarea.id,
        tipoTarea: tarea.tipoTarea?.nombreTarea ?? null,
        fechaInicio: tarea.fechaInicio ?? null,
        fechaFin: tarea.fechaFin ?? null,
        estado: String(tarea.estado),
        observacion: tarea.observacion ?? null,
      })),
      generadoEn: new Date(),
    };
  }
}