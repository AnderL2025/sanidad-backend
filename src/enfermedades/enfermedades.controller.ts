import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/guards/jwt.guard';
import { CatalogoService } from '../catalogo/catalogo.service';
import { FitoCatalogo } from '../catalogo/entities/fito.entities';

/**
 * Endpoint heredado que usa la app en Registrar Afectación.
 * Ahora lee de la BD (tabla fito_catalogo) y conserva la misma forma de respuesta
 * (id = código de la enfermedad), así que la app no necesita cambios.
 */
@Controller('enfermedades')
@UseGuards(JwtGuard)
export class EnfermedadesController {
  constructor(private readonly catalogo: CatalogoService) {}

  private formato(f: FitoCatalogo, tratamientos: FitoCatalogo[]) {
    return {
      id: f.codigo,
      nombreComun: f.nombreComun,
      nombreCientifico: f.nombreCientifico ?? '',
      clasificacion: f.clasificacion ?? '',
      nivelImportancia: f.nivelImportancia ?? '',
      sintomas: f.sintomas,
      organosAfectados: f.organosAfectados,
      condicionesFavorables: f.condicionesFavorables,
      productosAsociados: tratamientos.filter((t) => t.relacionados.includes(f.id)).map((t) => t.nombreComun),
      palabrasClave: [] as string[],
    };
  }

  private async todas() {
    const [enfs, trats] = await Promise.all([this.catalogo.listar('ENFERMEDAD'), this.catalogo.listar('TRATAMIENTO')]);
    return enfs.map((e) => this.formato(e, trats));
  }

  @Get()
  findAll() {
    return this.todas();
  }

  @Get('buscar')
  async buscar(@Query('sintoma') sintoma?: string) {
    const t = (sintoma ?? '').toLowerCase();
    return (await this.todas()).filter(
      (e) => e.nombreComun.toLowerCase().includes(t) || e.sintomas.some((s) => s.toLowerCase().includes(t)),
    );
  }

  @Get(':id')
  async findOne(@Param('id') codigo: string) {
    const e = (await this.todas()).find((x) => x.id === codigo);
    if (!e) throw new NotFoundException('No existe información registrada sobre esa enfermedad en el catálogo.');
    return e;
  }
}
