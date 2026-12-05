import { BadRequestException, Body, Controller, NotFoundException, Delete, Get, Header, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { createReadStream } from 'fs';
import { PeticionConSesion, SesionGuard } from '../auth/guards/sesion.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/guards/roles.decorator';
import { LimiteEscritura, LimiteEscrituraGuard } from '../auth/guards/limite-escritura.guard';
import { CatalogoService } from './catalogo.service';
import { enteroDeConsulta } from '../common/validacion';
import { FichaDto } from './dto/catalogo.dto';
import { TipoFito } from './entities/fito.entities';
import { ArchivoSubido, ImagenInterceptor } from './imagen.interceptor';

const EDITORES = ['ADMINISTRADOR', 'DOCENTE'];

/**
 * Lectura: cualquier usuario autenticado. Alta/edición/baja: solo ADMINISTRADOR y DOCENTE.
 * Imagen oficial de la ficha: la sube, reemplaza o quita solo ADMINISTRADOR/DOCENTE; cualquiera con sesión la ve.
 */
@Controller('catalogo')
@UseGuards(SesionGuard, RolesGuard)
export class CatalogoController {
  constructor(private readonly s: CatalogoService) {}

  private tipo(ruta: string): TipoFito {
    const t = ({ enfermedades: 'ENFERMEDAD', plagas: 'PLAGA', tratamientos: 'TRATAMIENTO' } as Record<string, TipoFito>)[ruta];
    if (!t) throw new NotFoundException(`Ruta de catálogo desconocida: ${ruta}`);
    return t;
  }

  /**
   * Sirve una imagen del catálogo. Va ANTES de GET :ruta/:id para que «imagenes/<archivo>» no se lea como una ficha.
   * Exige sesión (guardias de la clase): la carpeta no es pública. El nombre se valida antes de tocar el disco.
   */
  @Get('imagenes/:archivo')
  @Header('Cache-Control', 'private, max-age=86400')
  async imagen(@Param('archivo') archivo: string) {
    const { ruta, mime } = await this.s.archivoImagen(archivo);
    return new StreamableFile(createReadStream(ruta), { type: mime, disposition: 'inline' });
  }

  // ruta = enfermedades | plagas | tratamientos
  @Get(':ruta')
  listar(
    @Param('ruta') ruta: string,
    @Query('inactivos') i?: string,
    @Query('q') q?: string,
    @Query('limite') limite?: string,
  ) {
    if (q !== undefined && q.length > 200) throw new BadRequestException('La búsqueda admite hasta 200 caracteres');
    return this.s.listar(this.tipo(ruta), i === 'true', q, enteroDeConsulta(limite, 'limite'));
  }

  @Get(':ruta/:id')
  uno(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number) {
    return this.s.obtener(this.tipo(ruta), id);
  }

  @Get(':ruta/:id/tratamientos')
  async tratamientos(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number) {
    const tipo = this.tipo(ruta);
    if (tipo === 'TRATAMIENTO') throw new NotFoundException('Ruta inválida');
    await this.s.obtener(tipo, id);
    return this.s.tratamientosDe(id);
  }

  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Post(':ruta')
  @Roles(...EDITORES)
  crear(@Param('ruta') ruta: string, @Body() dto: FichaDto, @Req() r: PeticionConSesion) {
    return this.s.crear(this.tipo(ruta), dto, r.user.id);
  }

  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Patch(':ruta/:id')
  @Roles(...EDITORES)
  editar(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number, @Body() dto: FichaDto, @Req() r: PeticionConSesion) {
    return this.s.editar(this.tipo(ruta), id, dto, r.user.id);
  }

  /** Sube o reemplaza la imagen oficial (multipart, campo «archivo», JPEG/PNG/WebP por su contenido, hasta 5 MB). */
  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Post(':ruta/:id/imagen')
  @Roles(...EDITORES)
  @UseInterceptors(ImagenInterceptor)
  subirImagen(
    @Param('ruta') ruta: string,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Req() r: PeticionConSesion,
  ) {
    return this.s.ponerImagen(this.tipo(ruta), id, archivo?.buffer, r.user.id);
  }

  /** Quita la imagen oficial. Sin imagen responde 204 igual (idempotente). */
  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Delete(':ruta/:id/imagen')
  @Roles(...EDITORES)
  @HttpCode(204)
  async quitarImagen(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number, @Req() r: PeticionConSesion): Promise<void> {
    await this.s.quitarImagen(this.tipo(ruta), id, r.user.id);
  }

  @LimiteEscritura()
  @UseGuards(LimiteEscrituraGuard)
  @Delete(':ruta/:id')
  @Roles(...EDITORES)
  eliminar(@Param('ruta') ruta: string, @Param('id', ParseIntPipe) id: number, @Req() r: PeticionConSesion) {
    return this.s.eliminar(this.tipo(ruta), id, r.user.id);
  }
}
