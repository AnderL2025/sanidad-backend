import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import { join } from 'path';
import { configDesde } from '../chatbot.config';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { nuevoBorrador } from '../orquestacion/borrador';
import { Orquestador } from '../orquestacion/orquestador';
import { construirPeticion, extraerSecciones, ocultarDatosPersonales, seccionesFaltantes } from '../orquestacion/prompt';
import { leerRetryAfter, postJson } from './http';
import { Limitador, ProveedorLimitado } from './limitador';
import { ErrorLlm, PeticionLlm, ProveedorLlm } from './proveedor';
import { crearProveedorLimitado, cuerpoOpenAi, ProveedorOpenAiCompatible } from './proveedores';
import { limpiarSalidaModelo } from './salida';

const RAIZ = join(__dirname, '..', '..', '..');
const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
const kb = base.cargar();
const env = (o: Record<string, string>) => configDesde((k) => o[k]);

describe('perfiles de proveedor (Groq gratuito)', () => {
  it('groq trae URL, modelo y límites del plan gratuito', () => {
    const c = env({ LLM_PROVIDER: 'groq', LLM_API_KEY: 'x' });
    expect(c.urlBase).toBe('https://api.groq.com/openai/v1');
    expect(c.modelo).toBe('openai/gpt-oss-120b');
    expect(c.llmPeticionesPorMinuto).toBe(30);
    expect(c.llmTokensPorMinuto).toBe(8000);
    expect(c.llmPeticionesPorDia).toBe(1000);
    expect(c.presupuestoTokens).toBeLessThan(8000);
    expect(c.llmRazonamiento).toBe('low');
  });
  it('openai-compatible apuntando a Groq usa los límites de Groq; el .env manda', () => {
    const c = env({ LLM_PROVIDER: 'openai-compatible', LLM_BASE_URL: 'https://api.groq.com/openai/v1/', LLM_MODEL: 'qwen/qwen3.8-27b', LLM_PETICIONES_POR_MINUTO: '10' });
    expect(c.urlBase).toBe('https://api.groq.com/openai/v1');
    expect(c.modelo).toBe('qwen/qwen3.8-27b');
    expect(c.llmPeticionesPorMinuto).toBe(10);
    expect(c.llmTokensPorMinuto).toBe(8000);
    expect(c.llmRazonamiento).toBe('');
  });
  it('cerebras es la alternativa configurable', () => {
    const c = env({ LLM_PROVIDER: 'cerebras', LLM_API_KEY: 'x' });
    expect(c.urlBase).toBe('https://api.cerebras.ai/v1');
    expect(new ProveedorOpenAiCompatible(c).nombre).toBe('cerebras');
  });
  it('sin clave, groq no arranca (el módulo cae al mock)', () => {
    expect(() => crearProveedorLimitado(env({ LLM_PROVIDER: 'groq' }))).toThrow(ErrorLlm);
  });
  it('el cuerpo pide razonamiento bajo y que Groq no lo devuelva', () => {
    const c = env({ LLM_PROVIDER: 'groq', LLM_API_KEY: 'x' });
    const cuerpo = cuerpoOpenAi(c, { sistema: 's', mensajes: [{ rol: 'usuario', texto: 'hola' }], borrador: nuevoBorrador('saludo'), maxTokens: 100 });
    expect(cuerpo).toMatchObject({ model: 'openai/gpt-oss-120b', reasoning_effort: 'low', include_reasoning: false, max_tokens: 100 });
  });
});

describe('limitador de velocidad', () => {
  let t = 0;
  const reloj = () => t;
  const dormir = async (ms: number) => {
    t += ms;
  };

  it('respeta las peticiones por minuto esperando su turno', async () => {
    t = Date.UTC(2026, 10, 13, 12);
    const l = new Limitador({ peticionesPorMinuto: 2, tokensPorMinuto: 0, peticionesPorDia: 0 }, reloj, dormir);
    const ini = t;
    await l.turno(10, 120_000);
    await l.turno(10, 120_000);
    await l.turno(10, 120_000);
    expect(t - ini).toBe(60_000);
  });
  it('respeta los tokens por minuto', async () => {
    t = Date.UTC(2026, 10, 13, 12);
    const l = new Limitador({ peticionesPorMinuto: 0, tokensPorMinuto: 8000, peticionesPorDia: 0 }, reloj, dormir);
    await l.turno(5000, 120_000);
    expect(l.espera(5000)).toBe(60_000);
    expect(l.espera(2000)).toBe(0);
  });
  it('si la espera supera el máximo, falla rápido con "limite" (el chatbot responde con el borrador)', async () => {
    t = Date.UTC(2026, 10, 13, 12);
    const l = new Limitador({ peticionesPorMinuto: 1, tokensPorMinuto: 0, peticionesPorDia: 0 }, reloj, dormir);
    await l.turno(1, 0);
    await expect(l.turno(1, 5000)).rejects.toMatchObject({ codigo: 'limite' });
  });
  it('tope diario: se agota y vuelve al día siguiente (UTC)', async () => {
    t = Date.UTC(2026, 10, 13, 12);
    const l = new Limitador({ peticionesPorMinuto: 0, tokensPorMinuto: 0, peticionesPorDia: 2 }, reloj, dormir);
    await l.turno(1, 0);
    await l.turno(1, 0);
    expect(l.restantesHoy).toBe(0);
    await expect(l.turno(1, 999_999)).rejects.toThrow(/cupo diario/);
    t = Date.UTC(2026, 10, 14, 0, 1);
    expect(l.restantesHoy).toBe(2);
  });
  it('un 429 del proveedor pausa los envíos siguientes', async () => {
    t = Date.UTC(2026, 10, 13, 12);
    const l = new Limitador({ peticionesPorMinuto: 30, tokensPorMinuto: 0, peticionesPorDia: 0 }, reloj, dormir);
    const falla: ProveedorLlm = { nombre: 'x', modelo: 'x', generar: () => Promise.reject(new ErrorLlm('429', 'limite', true, 7000)) };
    const p = new ProveedorLimitado(falla, l, 60_000);
    const pet: PeticionLlm = { sistema: 's', mensajes: [], borrador: nuevoBorrador('saludo'), maxTokens: 10 };
    await expect(p.generar(pet)).rejects.toBeInstanceOf(ErrorLlm);
    expect(l.espera(1)).toBe(7000);
  });
});

describe('reintentos HTTP con retroceso exponencial', () => {
  let srv: Server;
  let url = '';
  let respuestas: ((res: ServerResponse) => void)[] = [];
  let recibidos: { headers: IncomingMessage['headers']; cuerpo: string }[] = [];
  beforeAll(async () => {
    srv = createServer((req, res) => {
      let cuerpo = '';
      req.on('data', (c) => (cuerpo += c));
      req.on('end', () => {
        recibidos.push({ headers: req.headers, cuerpo });
        (respuestas.shift() ?? ((r) => r.writeHead(500).end()))(res);
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => srv.close(() => r())));
  beforeEach(() => {
    respuestas = [];
    recibidos = [];
  });
  const ok = (r: ServerResponse) => r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: 'listo' } }] }));

  it('reintenta ante 429 (respetando Retry-After) y 5xx', async () => {
    respuestas = [(r) => r.writeHead(429, { 'retry-after': '0' }).end('{"error":"tokens per minute"}'), (r) => r.writeHead(503).end(), ok];
    const j = await postJson(url, {}, {}, 2000, 2, { baseMs: 1 });
    expect(j.choices[0].message.content).toBe('listo');
    expect(recibidos).toHaveLength(3);
  });
  it('no reintenta si se agotó el cupo diario y lo marca', async () => {
    respuestas = [(r) => r.writeHead(429, { 'retry-after': '3600' }).end('Rate limit reached on tokens per day (TPD)'), ok];
    await expect(postJson(url, {}, {}, 2000, 3, { baseMs: 1 })).rejects.toMatchObject({ codigo: 'limite', diario: true, esperaMs: 3_600_000 });
    expect(recibidos).toHaveLength(1);
  });
  it('no reintenta un 400', async () => {
    respuestas = [(r) => r.writeHead(400).end(), ok];
    await expect(postJson(url, {}, {}, 2000, 3, { baseMs: 1 })).rejects.toMatchObject({ codigo: 'peticion' });
    expect(recibidos).toHaveLength(1);
  });
  it('Retry-After en segundos o como fecha', () => {
    expect(leerRetryAfter('2')).toBe(2000);
    expect(leerRetryAfter(new Date(Date.now() + 5000).toUTCString())).toBeGreaterThan(3000);
    expect(leerRetryAfter(null)).toBeNull();
  });

  it('privacidad: al modelo externo no viaja ningún dato personal ni el token del usuario', async () => {
    respuestas = [ok, ok, ok];
    const cfg = env({ LLM_PROVIDER: 'openai-compatible', LLM_BASE_URL: url, LLM_MODEL: 'm', LLM_API_KEY: 'clave-del-proveedor', LLM_REINTENTOS: '0' });
    const m = new FuenteDatosMemoria(datosDePrueba());
    const o = new Orquestador(() => base.actual, m, m, new ProveedorOpenAiCompatible(cfg), { presupuestoTokens: 6000, maxTokensRespuesta: 500, historialMaxTurnos: 8 }, () => HOY);
    const tokenUsuario = 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI5In0.firma-secreta';
    await o.responder({
      mensaje: 'Soy estudiante9@demo.guanabana.test, cédula 1312345678: ¿cómo está el lote 1?',
      historial: [{ rol: 'usuario', texto: 'mi correo es ana.perez@uleam.edu.ec' }, { rol: 'asistente', texto: 'Con gusto.' }],
      loteId: 1,
      authHeader: tokenUsuario,
    });
    expect(recibidos.length).toBeGreaterThan(0);
    for (const r of recibidos) {
      expect(r.cuerpo).not.toMatch(/@demo\.guanabana\.test|@uleam\.edu\.ec|1312345678|eyJhbGci|firma-secreta|estudiante9/);
      expect(r.cuerpo).not.toMatch(/registrado_por|correo"|usuario_id|id_cliente/);
      // La única credencial que sale es la clave del proveedor, en su cabecera (nunca en el cuerpo).
      expect(r.headers.authorization).toBe('Bearer clave-del-proveedor');
      expect(r.cuerpo).not.toContain('clave-del-proveedor');
      // Sí viajan la pregunta (sin datos personales) y los datos del lote.
      expect(r.cuerpo).toMatch(/T001-L1|Lote 1/);
    }
  });
});

describe('mensaje de sistema compacto (secciones de reglas)', () => {
  it('todas las secciones de prompt.json existen en su archivo', () => {
    expect(seccionesFaltantes(kb)).toEqual([]);
  });
  it('copia las secciones tal cual, hasta el siguiente encabezado del mismo nivel', () => {
    const t = extraerSecciones(kb.reglas.get('11_RESTRICCIONES.md')!, ['No inventar información']);
    expect(t.startsWith('## No inventar información')).toBe(true);
    expect(t).not.toMatch(/Restricción 2/);
    expect(kb.reglas.get('11_RESTRICCIONES.md')!).toContain(t.split('\n').slice(2).join('\n').trim().split('\n')[0]);
  });
  it('con el presupuesto de Groq el sistema cabe en el cupo por minuto; con presupuesto grande van las reglas completas', () => {
    const b = nuevoBorrador('consulta_tecnica');
    const chico = construirPeticion(kb, b, 'hola', [], 6000, 1200);
    const grande = construirPeticion(kb, b, 'hola', [], 30000, 1200);
    expect(chico.tokensEstimados).toBeLessThanOrEqual(6000);
    expect(grande.peticion.sistema.length).toBeGreaterThan(chico.peticion.sistema.length * 2);
    expect(chico.peticion.sistema).toMatch(/Te llamas Anona/);
  });
  it('oculta correos, tokens, claves y números de identificación', () => {
    const t = ocultarDatosPersonales('a@b.com Bearer abc.def eyJa.b.c gsk_1234567890abcd 1312345678 y 26/10/2026 con 0.5 L y 84 %');
    expect(t).toBe('[correo] [token] [token] [clave] [número de identificación] y 26/10/2026 con 0.5 L y 84 %');
  });
});

describe('limpieza de la salida del modelo (texto plano)', () => {
  it('quita markdown y normaliza guiones y espacios tipográficos sin cambiar palabras ni números', () => {
    const t = limpiarSalidaModelo('## Antracnosis\n\nEn el **Lote 1 (T001‑L1)** la humedad fue 92 % y se usó *Difenoconazol 250 EC*.\n* uno\n• dos\n\n\n¿Desea `más`?  ');
    expect(t).toBe('Antracnosis\n\nEn el Lote 1 (T001-L1) la humedad fue 92 % y se usó Difenoconazol 250 EC.\n- uno\n- dos\n\n¿Desea más?');
  });
  it('escribe las fechas sin espacios alrededor de las barras', () => {
    expect(limpiarSalidaModelo('La última fue el 20 / 10 / 2026.')).toBe('La última fue el 20/10/2026.');
  });
  it('no toca listas numeradas, guiones de lista ni multiplicaciones', () => {
    expect(limpiarSalidaModelo('1. Uno\n- dos\n2 * 3')).toBe('1. Uno\n- dos\n2 * 3');
  });
});

describe('disyuntor del modelo (consolidado, Fase 6)', () => {
  const { ProveedorConDisyuntor } = require('./disyuntor');
  const { ErrorLlm } = require('./proveedor');
  const pet = { sistema: 's', mensajes: [{ rol: 'usuario', texto: 'x' }], maxTokens: 10 } as any;
  it('tras 3 fallos seguidos se salta el modelo; pasado el plazo prueba UNA vez y, si falla, el plazo se duplica', async () => {
    let t = 0;
    let llamadas = 0;
    let falla = true;
    const interno = { nombre: 'x', modelo: 'm', generar: async () => { llamadas++; if (falla) throw new ErrorLlm('caído', 'servidor', true); return 'ok'; } };
    const d = new ProveedorConDisyuntor(interno, 3, 1000, 8000, () => t);
    for (let i = 0; i < 3; i++) await expect(d.generar(pet)).rejects.toThrow();
    expect(d.estado).toBe('abierto');
    await expect(d.generar(pet)).rejects.toThrow(/disyuntor/);
    expect(llamadas).toBe(3);
    t = 1001;
    await expect(d.generar(pet)).rejects.toThrow('caído');
    expect(llamadas).toBe(4);
    t = 2500;
    expect(d.estado).toBe('abierto');
    t = 3002;
    falla = false;
    await expect(d.generar(pet)).resolves.toBe('ok');
    expect(d.estado).toBe('cerrado');
  });
  it('un error de la petición (clave inválida) no abre el disyuntor', async () => {
    const interno = { nombre: 'x', modelo: 'm', generar: async () => { throw new ErrorLlm('401', 'sin_clave'); } };
    const d = new ProveedorConDisyuntor(interno, 2, 1000);
    for (let i = 0; i < 4; i++) await expect(d.generar(pet)).rejects.toThrow('401');
    expect(d.estado).toBe('cerrado');
  });
});
