// @nestjs/config v12 es ESM y Jest (CommonJS) no lo carga; aquí solo se necesita el tipo ConfigService.
jest.mock('@nestjs/config', () => ({ ConfigService: class ConfigService {}, ConfigModule: class ConfigModule {} }));
// @nestjs/typeorm v12 también es ESM: solo hace falta el token del repositorio (la prueba usa un repositorio en memoria).
jest.mock('@nestjs/typeorm', () => {
  const { Inject } = jest.requireActual('@nestjs/common');
  const token = (e: { name: string }) => `Repositorio_${e.name}`;
  return { getRepositoryToken: token, InjectRepository: (e: { name: string }) => Inject(token(e)) };
});
jest.setTimeout(30_000);
import { ExecutionContext, INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ThrottlerModule } from '@nestjs/throttler';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import * as request from 'supertest';
import { configurarApp } from '../app.setup';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { CatalogoController } from './catalogo.controller';
import { CatalogoService } from './catalogo.service';
import { FitoCatalogo } from './entities/fito.entities';
import { archivoDeUrl, formatoDeImagen, PREFIJO_URL_IMAGEN, rutaDeArchivo } from './imagen-catalogo';

// ───── archivos de prueba: solo importan los primeros bytes (la firma) ─────
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF\0'), Buffer.alloc(3000, 7), Buffer.from([0xff, 0xd9])]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2000, 3)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x10, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(1000, 1)]);
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(500, 2)]);
const TEXTO = Buffer.from('esto no es una imagen, aunque diga .jpg');

/** Sesión falsa: "Bearer docente" | "Bearer admin" | "Bearer estudiante"; sin token → 401 (como el guard real). */
const sesionFalsa = {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const h: string | undefined = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) throw new UnauthorizedException('Falta el token de sesión');
    const quien = h.slice(7);
    const rol = quien === 'docente' ? 'DOCENTE' : quien === 'admin' ? 'ADMINISTRADOR' : 'ESTUDIANTE';
    req.user = { id: quien === 'docente' ? 2 : quien === 'admin' ? 1 : 9, rol, permisos: ['FITO_CONSULTAR'], nombres: '', apellidos: '', debe_cambiar_clave: false };
    req.authHeader = h;
    return true;
  },
};

/** fito_catalogo en memoria: lo justo que usan obtener, la transacción y la auditoría. */
class RepoFalso {
  fichas = new Map<number, Partial<FitoCatalogo>>();
  auditoria: unknown[][] = [];
  reiniciar() {
    this.fichas.clear();
    this.auditoria = [];
    this.fichas.set(1, { id: 1, tipo: 'ENFERMEDAD', codigo: 'ANTRACNOSIS', nombreComun: 'Antracnosis', imagenUrl: null, estado: 'ACTIVO' });
    this.fichas.set(2, { id: 2, tipo: 'PLAGA', codigo: 'COCHINILLA', nombreComun: 'Cochinilla', imagenUrl: null, estado: 'ACTIVO' });
    this.fichas.set(3, { id: 3, tipo: 'TRATAMIENTO', codigo: 'COBRE', nombreComun: 'Cobre', imagenUrl: 'https://ejemplo.org/cobre.jpg', estado: 'ACTIVO' });
  }
  findOne = async (o: { where: { id: number; tipo: string } }) => {
    const f = this.fichas.get(o.where.id);
    return f && f.tipo === o.where.tipo ? { ...f } : null;
  };
  private readonly gestor = {
    findOne: (_e: unknown, o: { where: { id: number; tipo: string } }) => this.findOne(o),
    save: async (f: Partial<FitoCatalogo>) => {
      this.fichas.set(f.id!, { ...f });
      return { ...f };
    },
    query: async (_sql: string, p: unknown[]) => {
      this.auditoria.push(p);
      return [];
    },
  };
  manager = { transaction: async (fn: (m: unknown) => Promise<unknown>) => fn(this.gestor) };
}

describe('Imagen oficial de la ficha del catálogo (POST/DELETE /catalogo/:ruta/:id/imagen, GET /catalogo/imagenes/:archivo)', () => {
  let app: INestApplication;
  let raiz: string;
  let carpeta: string;
  const repo = new RepoFalso();
  const api = () => request(app.getHttpServer());
  const archivos = () => (existsSync(carpeta) ? readdirSync(carpeta) : []);
  const subir = (ruta: string, quien: string, buf: Buffer, nombre = 'foto.jpg', tipo = 'image/jpeg') =>
    api().post(`/api/v1/catalogo/${ruta}/imagen`).set('Authorization', `Bearer ${quien}`).attach('archivo', buf, { filename: nombre, contentType: tipo });
  const nombreDe = (url: string) => url.slice(PREFIJO_URL_IMAGEN.length);

  beforeAll(async () => {
    raiz = mkdtempSync(join(tmpdir(), 'sanidad-img-'));
    carpeta = join(raiz, 'uploads', 'catalogo');
    process.env.CATALOGO_UPLOADS_DIR = carpeta;
    // Un archivo FUERA de la carpeta: nadie debe poder leerlo por la ruta de imágenes.
    writeFileSync(join(raiz, 'secreto.jpg'), JPEG);
    mkdirSync(join(raiz, 'uploads'), { recursive: true });
    writeFileSync(join(raiz, 'uploads', 'secreto.jpg'), JPEG);
    jest.spyOn(CatalogoService.prototype, 'onModuleInit').mockResolvedValue(undefined);
    const mod = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
      controllers: [CatalogoController],
      providers: [CatalogoService, { provide: getRepositoryToken(FitoCatalogo), useValue: repo }],
    })
      .overrideGuard(SesionGuard)
      .useValue(sesionFalsa)
      .compile();
    app = mod.createNestApplication({ logger: false });
    configurarApp(app);
    await app.init();
  });
  beforeEach(() => {
    repo.reiniciar();
    rmSync(carpeta, { recursive: true, force: true });
  });
  afterAll(async () => {
    await app.close();
    delete process.env.CATALOGO_UPLOADS_DIR;
    rmSync(raiz, { recursive: true, force: true });
  });

  // ───── subir ─────
  it('el docente sube una imagen: se guarda con nombre <tipo>_<id>_<uuid>.jpg y la ficha queda con la ruta con que se sirve', async () => {
    const r = await subir('enfermedades/1', 'docente', JPEG).expect(201);
    expect(r.body.id).toBe(1);
    expect(r.body.imagenUrl).toMatch(/^\/api\/v1\/catalogo\/imagenes\/enfermedad_1_[0-9a-f-]{36}\.jpg$/);
    expect(archivos()).toEqual([nombreDe(r.body.imagenUrl)]);
    expect(readFileSync(join(carpeta, nombreDe(r.body.imagenUrl)))).toEqual(JPEG);
    expect(repo.fichas.get(1)!.imagenUrl).toBe(r.body.imagenUrl);
    expect(r.body.imagenUrl).not.toContain(carpeta); // nunca la ruta del disco
    expect(repo.auditoria).toHaveLength(1);
    expect(repo.auditoria[0][0]).toBe(2); // quién
  });

  it('el administrador también puede, y PNG y WebP se aceptan por su contenido', async () => {
    const png = await subir('plagas/2', 'admin', PNG, 'x.png', 'image/png').expect(201);
    expect(png.body.imagenUrl).toMatch(/plaga_2_[0-9a-f-]{36}\.png$/);
    const webp = await subir('plagas/2', 'admin', WEBP, 'x.webp', 'image/webp').expect(201);
    expect(webp.body.imagenUrl).toMatch(/plaga_2_[0-9a-f-]{36}\.webp$/);
  });

  it('403: un estudiante no puede subir, y no se escribe nada en la carpeta', async () => {
    const r = await subir('enfermedades/1', 'estudiante', JPEG).expect(403);
    expect(r.body.message).toMatch(/permisos/);
    expect(archivos()).toEqual([]);
    expect(repo.fichas.get(1)!.imagenUrl).toBeNull();
  });

  it('401: sin sesión no se sube', async () => {
    await api().post('/api/v1/catalogo/enfermedades/1/imagen').attach('archivo', JPEG, 'a.jpg').expect(401);
  });

  it('400: no llegó archivo (sin multipart, o el campo vacío)', async () => {
    const r = await api().post('/api/v1/catalogo/enfermedades/1/imagen').set('Authorization', 'Bearer docente').send({}).expect(400);
    expect(r.body.message).toMatch(/archivo/);
    await api().post('/api/v1/catalogo/enfermedades/1/imagen').set('Authorization', 'Bearer docente').field('otro', 'x').expect(400);
  });

  it('400: llegó más de un archivo, o en otro campo', async () => {
    const dos = await api()
      .post('/api/v1/catalogo/enfermedades/1/imagen')
      .set('Authorization', 'Bearer docente')
      .attach('archivo', JPEG, 'a.jpg')
      .attach('archivo', JPEG, 'b.jpg')
      .expect(400);
    expect(dos.body.message).toMatch(/una sola imagen/);
    await api().post('/api/v1/catalogo/enfermedades/1/imagen').set('Authorization', 'Bearer docente').attach('foto', JPEG, 'a.jpg').expect(400);
    expect(archivos()).toEqual([]);
  });

  it('404: la ficha no existe, o es de otro tipo, o la ruta no es del catálogo', async () => {
    await subir('enfermedades/999', 'docente', JPEG).expect(404);
    await subir('plagas/1', 'docente', JPEG).expect(404); // la 1 es una enfermedad
    await subir('frutas/1', 'docente', JPEG).expect(404);
    expect(archivos()).toEqual([]);
  });

  it('413: pesa más de 5 MB', async () => {
    const grande = Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(5 * 1024 * 1024 + 1, 1)]);
    const r = await subir('enfermedades/1', 'docente', grande);
    expect(r.status).toBe(413);
    expect(r.body.message).toMatch(/5 MB/);
    expect(archivos()).toEqual([]);
  });

  it('justo 5 MB sí se acepta', async () => {
    const justo = Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(5 * 1024 * 1024 - 4, 1)]);
    await subir('enfermedades/1', 'docente', justo).expect(201);
  });

  it('415: el contenido no es JPEG/PNG/WebP aunque el nombre y el Content-Type digan que sí', async () => {
    const r = await subir('enfermedades/1', 'docente', TEXTO, 'foto.jpg', 'image/jpeg').expect(415);
    expect(r.body.message).toMatch(/JPEG, PNG o WebP/);
    await subir('enfermedades/1', 'docente', GIF, 'foto.png', 'image/png').expect(415);
    expect(archivos()).toEqual([]);
    expect(repo.fichas.get(1)!.imagenUrl).toBeNull();
  });

  // ───── reemplazar ─────
  it('reemplazar borra el archivo anterior: en la carpeta queda solo el nuevo', async () => {
    const a = await subir('enfermedades/1', 'docente', JPEG).expect(201);
    const b = await subir('enfermedades/1', 'docente', PNG, 'b.png', 'image/png').expect(201);
    expect(b.body.imagenUrl).not.toBe(a.body.imagenUrl);
    expect(archivos()).toEqual([nombreDe(b.body.imagenUrl)]);
    await api().get(a.body.imagenUrl).set('Authorization', 'Bearer estudiante').expect(404);
  });

  it('si la ficha tenía una dirección externa (puesta con PATCH), se reemplaza sin intentar borrar nada fuera de la carpeta', async () => {
    const r = await subir('tratamientos/3', 'docente', JPEG).expect(201);
    expect(r.body.imagenUrl).toMatch(/tratamiento_3_/);
    expect(archivos()).toHaveLength(1);
  });

  // ───── ver ─────
  it('un estudiante ve la imagen (200, con su tipo real) pero no puede subirla (403)', async () => {
    const a = await subir('enfermedades/1', 'docente', JPEG).expect(201);
    const r = await api().get(a.body.imagenUrl).set('Authorization', 'Bearer estudiante').expect(200);
    expect(r.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.from(r.body as Buffer)).toEqual(JPEG);
    await subir('enfermedades/1', 'estudiante', PNG, 'x.png', 'image/png').expect(403);
  });

  it('ver la imagen exige sesión: la carpeta no es pública', async () => {
    const a = await subir('enfermedades/1', 'docente', JPEG).expect(201);
    await api().get(a.body.imagenUrl).expect(401);
  });

  it('404: el nombre es válido pero el archivo no está', async () => {
    await api().get('/api/v1/catalogo/imagenes/enfermedad_1_00000000-0000-4000-8000-000000000000.jpg').set('Authorization', 'Bearer estudiante').expect(404);
  });

  it('un nombre con ".." no sale de la carpeta', async () => {
    await subir('enfermedades/1', 'docente', JPEG).expect(201); // la carpeta existe
    for (const malo of ['..%2Fsecreto.jpg', '..%2F..%2Fsecreto.jpg', '..%5C..%5Csecreto.jpg', '%2E%2E%2F%2E%2E%2Fsecreto.jpg', '..', 'enfermedad_1_..jpg']) {
      const r = await api().get(`/api/v1/catalogo/imagenes/${malo}`).set('Authorization', 'Bearer docente');
      expect([400, 404]).toContain(r.status);
      expect(r.headers['content-type'] ?? '').not.toMatch(/^image\//);
    }
    // Rutas sin codificar: Express las normaliza y nunca llegan a la carpeta de imágenes.
    const r = await api().get('/api/v1/catalogo/imagenes/../../secreto.jpg').set('Authorization', 'Bearer docente');
    expect(r.headers['content-type'] ?? '').not.toMatch(/^image\//);
  });

  it('la ruta de imágenes no choca con GET /catalogo/:ruta/:id', async () => {
    await api().get('/api/v1/catalogo/enfermedades/1').set('Authorization', 'Bearer estudiante').expect(200);
  });

  // ───── quitar ─────
  it('quitar pone imagen_url en null y borra el archivo; quitar otra vez también responde 204', async () => {
    await subir('enfermedades/1', 'docente', JPEG).expect(201);
    await api().delete('/api/v1/catalogo/enfermedades/1/imagen').set('Authorization', 'Bearer docente').expect(204);
    expect(repo.fichas.get(1)!.imagenUrl).toBeNull();
    expect(archivos()).toEqual([]);
    await api().delete('/api/v1/catalogo/enfermedades/1/imagen').set('Authorization', 'Bearer docente').expect(204);
  });

  it('quitar: 403 para el estudiante, 404 si la ficha no existe', async () => {
    await subir('enfermedades/1', 'docente', JPEG).expect(201);
    await api().delete('/api/v1/catalogo/enfermedades/1/imagen').set('Authorization', 'Bearer estudiante').expect(403);
    expect(archivos()).toHaveLength(1);
    await api().delete('/api/v1/catalogo/enfermedades/999/imagen').set('Authorization', 'Bearer docente').expect(404);
  });

  it('quitar una dirección externa la deja en null sin tocar el disco', async () => {
    await api().delete('/api/v1/catalogo/tratamientos/3/imagen').set('Authorization', 'Bearer docente').expect(204);
    expect(repo.fichas.get(3)!.imagenUrl).toBeNull();
  });
});

describe('imagen-catalogo: reglas puras', () => {
  const ant = process.env.CATALOGO_UPLOADS_DIR;
  beforeAll(() => {
    process.env.CATALOGO_UPLOADS_DIR = join(tmpdir(), 'sanidad-reglas', 'catalogo');
    mkdirSync(process.env.CATALOGO_UPLOADS_DIR, { recursive: true });
  });
  afterAll(() => (process.env.CATALOGO_UPLOADS_DIR = ant));

  it('reconoce el formato por la firma, no por el nombre', () => {
    expect(formatoDeImagen(JPEG)?.ext).toBe('jpg');
    expect(formatoDeImagen(PNG)?.ext).toBe('png');
    expect(formatoDeImagen(WEBP)?.ext).toBe('webp');
    expect(formatoDeImagen(GIF)).toBeNull();
    expect(formatoDeImagen(TEXTO)).toBeNull();
    expect(formatoDeImagen(Buffer.alloc(0))).toBeNull();
    expect(formatoDeImagen(Buffer.from('RIFF\0\0\0\0WAVE'))).toBeNull();
  });

  it('rutaDeArchivo solo acepta nombres generados por el servidor y siempre dentro de la carpeta', () => {
    const bueno = 'plaga_12_0f8fad5b-d9cb-469f-a165-70867728950e.webp';
    expect(rutaDeArchivo(bueno)).toBe(join(process.env.CATALOGO_UPLOADS_DIR!, bueno));
    for (const malo of ['../x.jpg', '..\\x.jpg', '/etc/passwd', 'C:\\Windows\\win.ini', `${bueno}/../../x`, `../${bueno}`, 'plaga_12_x.jpg', 'fruta_1_0f8fad5b-d9cb-469f-a165-70867728950e.jpg', '']) {
      expect(rutaDeArchivo(malo)).toBeNull();
    }
  });

  it('archivoDeUrl solo reconoce las direcciones propias', () => {
    const n = 'enfermedad_1_0f8fad5b-d9cb-469f-a165-70867728950e.jpg';
    expect(archivoDeUrl(`${PREFIJO_URL_IMAGEN}${n}`)).toBe(n);
    expect(archivoDeUrl(`https://otro.org${PREFIJO_URL_IMAGEN}${n}`)).toBeNull();
    expect(archivoDeUrl(`${PREFIJO_URL_IMAGEN}../${n}`)).toBeNull();
    expect(archivoDeUrl(null)).toBeNull();
  });
});
