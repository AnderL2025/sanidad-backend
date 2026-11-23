// @nestjs/config v12 es ESM y Jest (CommonJS) no lo carga; aquí solo se necesita el tipo ConfigService.
jest.mock('@nestjs/config', () => ({ ConfigService: class ConfigService {}, ConfigModule: class ConfigModule {} }));
// Con la suite de aceptación corriendo en paralelo, una petición puede pasar de los 5 s por defecto.
jest.setTimeout(30_000);
import { ExecutionContext, INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { join } from 'path';
import * as request from 'supertest';
import { configurarApp, origenesCors } from '../app.setup';
import { RolesGuard } from '../auth/guards/roles.guard';
import { SesionGuard } from '../auth/guards/sesion.guard';
import { CONFIG_CHATBOT, ConfigChatbot } from './chatbot.config';
import { ChatbotController } from './chatbot.controller';
import { ChatbotService } from './chatbot.service';
import { BaseConocimientoService } from './conocimiento/base-conocimiento.service';
import { datosDePrueba } from './datos/fixtures';
import { FUENTE_DATOS, FUENTE_LABORES } from './datos/fuente-datos';
import { FuenteDatosMemoria } from './datos/fuente-datos.memoria';
import { LimiteChatbotGuard } from './limite.guard';
import { PROVEEDOR_LLM } from './llm/proveedor';
import { PermisosGuard } from '../auth/guards/permisos.guard';
import { ProveedorMock } from './llm/proveedores';

const RAIZ = join(__dirname, '..', '..');
const CFG: ConfigChatbot = {
  proveedor: 'mock', apiKey: '', modelo: 'mock', urlBase: '', timeoutMs: 1000, reintentos: 0, maxTokensRespuesta: 1000,
  presupuestoTokens: 30000, dirConocimiento: join(RAIZ, 'conocimiento'), dirReglas: join(RAIZ, 'reglas'), limitePorMinuto: 3, limiteGlobalPorMinuto: 600,
  historialMaxTurnos: 8, erpUrl: '', llmPeticionesPorMinuto: 0, llmTokensPorMinuto: 0, llmPeticionesPorDia: 0, llmEsperaMaximaMs: 0,
  llmRazonamiento: '', llmModelosRespaldo: [], cerebrasApiKey: '', cacheMaximo: 0, cacheMinutos: 0, cacheMinutosDatos: 30,
};

/** Sesión falsa: "Bearer docente" / "Bearer estudiante-N"; sin token → 401 (como el guard real). */
const sesionFalsa = {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const h: string | undefined = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) throw new UnauthorizedException('Falta el token de sesión');
    const quien = h.slice(7);
    // "Bearer sinpermiso": usuario de otro módulo sin permisos de Sanidad.
    const permisos = quien === 'sinpermiso' ? [] : ['FITO_CONSULTAR'];
    req.user = { id: quien === 'docente' ? 2 : Number(quien.split('-')[1] ?? 9), rol: quien === 'docente' ? 'DOCENTE' : 'ESTUDIANTE', permisos, nombres: '', apellidos: '', debe_cambiar_clave: false };
    req.authHeader = h;
    return true;
  },
};

async function crearApp(cors?: string, entorno?: string): Promise<INestApplication> {
  const m = new FuenteDatosMemoria(datosDePrueba());
  const mod = await Test.createTestingModule({
    controllers: [ChatbotController],
    providers: [
      { provide: CONFIG_CHATBOT, useValue: CFG },
      { provide: FUENTE_DATOS, useValue: m },
      { provide: FUENTE_LABORES, useValue: m },
      { provide: PROVEEDOR_LLM, useValue: new ProveedorMock() },
      BaseConocimientoService,
      LimiteChatbotGuard,
      RolesGuard,
      PermisosGuard,
      ChatbotService,
    ],
  })
    .overrideGuard(SesionGuard)
    .useValue(sesionFalsa)
    .compile();
  const app = mod.createNestApplication({ logger: false });
  configurarApp(app, cors, entorno);
  await app.init();
  return app;
}

describe('POST /api/v1/chatbot/preguntas', () => {
  let app: INestApplication;
  beforeAll(async () => (app = await crearApp()));
  afterAll(() => app.close());

  it('responde con la estructura del contrato', async () => {
    const r = await request(app.getHttpServer()).post('/api/v1/chatbot/preguntas').set('Authorization', 'Bearer estudiante-1').send({ mensaje: '¿Qué es la antracnosis?' }).expect(200);
    expect(Object.keys(r.body).sort()).toEqual(['advertencias', 'datos_usados', 'fuentes', 'intencion', 'respuesta', 'sugerencias']);
    expect(r.body.intencion).toBe('consulta_tecnica');
    expect(r.body.fuentes[0]).toMatchObject({ tipo: 'conocimiento', archivo: '02_ENFERMEDADES.md' });
  });

  it('GET sugerencias: hasta 4, etiquetas cortas, solo lectura y con sesión', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/chatbot/sugerencias?lote_id=1').set('Authorization', 'Bearer estudiante-1').expect(200);
    expect(r.body.sugerencias.length).toBeGreaterThan(0);
    expect(r.body.sugerencias.length).toBeLessThanOrEqual(4);
    for (const s of r.body.sugerencias) expect(s.texto.length).toBeLessThanOrEqual(28);
    await request(app.getHttpServer()).get('/api/v1/chatbot/sugerencias').expect(401);
  });

  it('GET avisos: frases cortas con la pregunta que lanzan; con sesión', async () => {
    const r = await request(app.getHttpServer()).get('/api/v1/chatbot/avisos').set('Authorization', 'Bearer estudiante-1').expect(200);
    expect(Array.isArray(r.body.avisos)).toBe(true);
    for (const a of r.body.avisos) {
      expect(Object.keys(a).sort()).toEqual(['lote_id', 'pregunta', 'texto', 'tipo']);
      expect(a.texto.length).toBeLessThanOrEqual(70);
    }
    await request(app.getHttpServer()).get('/api/v1/chatbot/avisos').expect(401);
  });

  it('comprime con gzip las respuestas grandes si el cliente lo acepta', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/chatbot/preguntas')
      .set('Authorization', 'Bearer estudiante-2')
      .set('Accept-Encoding', 'gzip')
      .send({ mensaje: 'Muéstrame el estado del lote 1' })
      .expect(200);
    expect(r.headers['content-encoding']).toBe('gzip');
    expect(r.body.respuesta).toMatch(/Lote 1/);
  });

  it('acepta historial y lote_id', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/chatbot/preguntas')
      .set('Authorization', 'Bearer estudiante-2')
      .send({ mensaje: '¿y los sensores?', lote_id: 1, historial: [{ rol: 'usuario', texto: 'hola' }, { rol: 'asistente', texto: 'Hola', sugerencias: ['A'] }] })
      .expect(200);
    expect(r.body.datos_usados.lote.codigo).toBe('T001-L1');
  });

  let n = 0;
  it.each([
    [{}, 'mensaje'],
    [{ mensaje: '' }, 'vacío'],
    [{ mensaje: 'x'.repeat(1001) }, '1000'],
    [{ mensaje: 'hola', extra: 1 }, 'extra'],
    [{ mensaje: 'hola', historial: [{ rol: 'sistema', texto: 'x' }] }, 'rol'],
    [{ mensaje: 'hola', lote_id: 'uno' }, 'lote_id'],
  ])('valida la entrada %j', async (cuerpo, pista) => {
    // Usuario distinto por caso: el límite por minuto también cuenta las peticiones inválidas.
    const r = await request(app.getHttpServer()).post('/api/v1/chatbot/preguntas').set('Authorization', `Bearer estudiante-${100 + ++n}`).send(cuerpo).expect(400);
    expect(JSON.stringify(r.body.message)).toMatch(new RegExp(pista));
    expect(r.body).toMatchObject({ statusCode: 400, path: '/api/v1/chatbot/preguntas' });
  });

  it('sin token: 401', async () => {
    await request(app.getHttpServer()).post('/api/v1/chatbot/preguntas').send({ mensaje: 'hola' }).expect(401);
  });

  it('limita las preguntas por usuario (429) sin afectar a otros usuarios', async () => {
    const s = app.getHttpServer();
    for (let i = 0; i < 3; i++) await request(s).post('/api/v1/chatbot/preguntas').set('Authorization', 'Bearer estudiante-50').send({ mensaje: 'Hola' }).expect(200);
    const r = await request(s).post('/api/v1/chatbot/preguntas').set('Authorization', 'Bearer estudiante-50').send({ mensaje: 'Hola' }).expect(429);
    expect(r.headers['retry-after']).toBeDefined();
    await request(s).post('/api/v1/chatbot/preguntas').set('Authorization', 'Bearer estudiante-51').send({ mensaje: 'Hola' }).expect(200);
  });

  it('reindexar: solo docente o administrador', async () => {
    await request(app.getHttpServer()).post('/api/v1/chatbot/reindexar').set('Authorization', 'Bearer estudiante-4').expect(403);
    const r = await request(app.getHttpServer()).post('/api/v1/chatbot/reindexar').set('Authorization', 'Bearer docente').expect(200);
    expect(r.body.fragmentos).toBeGreaterThan(200);
  });

  it('la ruta vieja del stub ya no existe', async () => {
    await request(app.getHttpServer()).post('/api/v1/chatbot/preguntar').set('Authorization', 'Bearer estudiante-5').send({ mensaje: 'hola' }).expect(404);
  });

  it('helmet sigue activo', async () => {
    const r = await request(app.getHttpServer()).post('/api/v1/chatbot/preguntas').set('Authorization', 'Bearer estudiante-6').send({ mensaje: 'Hola' });
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });

  it('sin permisos de Sanidad: 403 en preguntas, sugerencias y avisos', async () => {
    for (const [m, ruta] of [['post', '/api/v1/chatbot/preguntas'], ['get', '/api/v1/chatbot/sugerencias'], ['get', '/api/v1/chatbot/avisos']] as const) {
      const r = await (request(app.getHttpServer()) as any)[m](ruta).set('Authorization', 'Bearer sinpermiso').send(m === 'post' ? { mensaje: 'Hola' } : undefined);
      expect(r.status).toBe(403);
    }
  });

  it('sin CORS_ORIGENES: cualquier origen (como antes)', async () => {
    const r = await request(app.getHttpServer()).options('/api/v1/chatbot/preguntas').set('Origin', 'http://cualquiera.test').set('Access-Control-Request-Method', 'POST');
    expect(r.status).toBe(204);
    expect(r.headers['access-control-allow-origin']).toBe('*');
  });
});

describe('CORS configurado', () => {
  let app: INestApplication;
  beforeAll(async () => (app = await crearApp('http://web.sanidad.test, http://localhost:5173')));
  afterAll(() => app.close());

  it('lee la lista de orígenes', () => {
    expect(origenesCors(' a , ,b ')).toEqual(['a', 'b']);
    expect(origenesCors(undefined)).toEqual([]);
  });

  it('permite el origen configurado (preflight y petición)', async () => {
    const pre = await request(app.getHttpServer()).options('/api/v1/chatbot/preguntas').set('Origin', 'http://web.sanidad.test').set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'authorization,content-type');
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-origin']).toBe('http://web.sanidad.test');
    expect(pre.headers['access-control-allow-headers']).toMatch(/Authorization/);
    const r = await request(app.getHttpServer()).post('/api/v1/chatbot/preguntas').set('Origin', 'http://localhost:5173').set('Authorization', 'Bearer estudiante-7').send({ mensaje: 'Hola' }).expect(200);
    expect(r.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('no devuelve permiso CORS a otro origen', async () => {
    const r = await request(app.getHttpServer()).post('/api/v1/chatbot/preguntas').set('Origin', 'http://otro.test').set('Authorization', 'Bearer estudiante-8').send({ mensaje: 'Hola' });
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('en producción sin CORS_ORIGENES no se da permiso a ningún origen de navegador', async () => {
    const prod = await crearApp('', 'production');
    const r = await request(prod.getHttpServer()).post('/api/v1/chatbot/preguntas').set('Origin', 'http://cualquiera.test').set('Authorization', 'Bearer estudiante-10').send({ mensaje: 'Hola' });
    expect(r.status).toBe(200); // la app móvil no manda Origin y sigue funcionando; el navegador no recibe permiso
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    await prod.close();
  });

  it('las peticiones sin Origin (app móvil) siguen funcionando', async () => {
    await request(app.getHttpServer()).post('/api/v1/chatbot/preguntas').set('Authorization', 'Bearer estudiante-9').send({ mensaje: 'Hola' }).expect(200);
  });
});
