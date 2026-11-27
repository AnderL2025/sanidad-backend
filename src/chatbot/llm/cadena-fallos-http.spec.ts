import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import { join } from 'path';
import { configDesde } from '../chatbot.config';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { Orquestador } from '../orquestacion/orquestador';
import { ProveedorCadena } from './cadena';
import { crearProveedorLimitado } from './proveedores';

/**
 * Ronda «ERP real», Fase 6 (27/11/2026): la cadena de modelos probada FORZANDO los fallos por HTTP de verdad (los
 * proveedores reales hablando con un servidor falso que imita la API de Groq), no con proveedores simulados en memoria.
 * El comportamiento lo decide el nombre del modelo: «sin-cupo» 429, «caido» 500, «retirado» 404, «lento» no responde a
 * tiempo, «vacio» 200 sin texto, «clave-mala» 401 y «bien» responde.
 */
const TEXTO_BIEN =
  'La antracnosis la causa un hongo. ¿Te cuento cómo prevenirla?';
let servidor: Server;
let url = '';
const llamadas: string[] = [];

function responder(req: IncomingMessage, res: ServerResponse) {
  let cuerpo = '';
  req.on('data', (c) => (cuerpo += c));
  req.on('end', () => {
    const modelo = String(
      (JSON.parse(cuerpo || '{}') as { model?: string }).model,
    );
    llamadas.push(modelo);
    const json = (s: number, o: unknown) =>
      res
        .writeHead(s, { 'content-type': 'application/json' })
        .end(JSON.stringify(o));
    switch (modelo) {
      case 'sin-cupo':
        return json(429, { error: { message: 'Rate limit reached' } });
      case 'caido':
        return json(500, { error: { message: 'internal' } });
      case 'retirado':
        return json(404, {
          error: { message: 'The model has been decommissioned' },
        });
      case 'clave-mala':
        return json(401, { error: { message: 'Invalid API Key' } });
      case 'vacio':
        return json(200, { choices: [{ message: { content: '' } }] });
      case 'lento':
        return void setTimeout(
          () => json(200, { choices: [{ message: { content: TEXTO_BIEN } }] }),
          3000,
        );
      default:
        return json(200, { choices: [{ message: { content: TEXTO_BIEN } }] });
    }
  });
}

beforeAll(async () => {
  servidor = createServer(responder);
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => servidor.close(() => r())));
beforeEach(() => (llamadas.length = 0));

/** Config como la del .env, con el servidor falso, sin reintentos y un tiempo máximo corto. */
const cadena = (principal: string, respaldo: string[]) =>
  crearProveedorLimitado(
    configDesde(
      (k) =>
        ({
          LLM_PROVIDER: 'openai-compatible',
          LLM_BASE_URL: url,
          LLM_API_KEY: 'clave-de-prueba',
          LLM_MODEL: principal,
          LLM_MODELOS_RESPALDO: respaldo.join(','),
          LLM_TIMEOUT_MS: '800',
          LLM_REINTENTOS: '0',
        })[k],
    ),
  );

function orquestador(llm: ReturnType<typeof cadena>) {
  const base = new BaseConocimiento(
    join(__dirname, '..', '..', '..', 'conocimiento'),
    join(__dirname, '..', '..', '..', 'reglas'),
  );
  base.cargar();
  const m = new FuenteDatosMemoria(datosDePrueba());
  return new Orquestador(
    () => base.actual,
    m,
    m,
    llm,
    { presupuestoTokens: 6000, maxTokensRespuesta: 500, historialMaxTurnos: 8 },
    () => HOY,
  );
}

describe('cadena de modelos con fallos forzados por HTTP', () => {
  it('429 → 500 → 404 → vacío → responde el quinto; el usuario recibe la respuesta del modelo que funcionó', async () => {
    const llm = cadena('sin-cupo', ['caido', 'retirado', 'vacio', 'bien']);
    expect(llm).toBeInstanceOf(ProveedorCadena);
    const r = await orquestador(llm).responder({
      mensaje: '¿Qué es la antracnosis?',
    });
    expect(llamadas).toEqual([
      'sin-cupo',
      'caido',
      'retirado',
      'vacio',
      'bien',
    ]);
    expect(r.respuesta).toContain('hongo');
    const modelo = r.datos_usados.modelo as { origen_respuesta: string };
    expect(modelo.origen_respuesta).not.toBe('borrador_sin_modelo');
    expect(r.datos_usados.modelo_que_respondio).toBe('openai-compatible:bien');
    expect(r.advertencias.join(' ')).not.toMatch(/429|500|404|modelo|error/i);
  });

  it('el que no responde a tiempo se salta igual', async () => {
    const r = await orquestador(cadena('lento', ['bien'])).responder({
      mensaje: '¿Qué es la antracnosis?',
    });
    expect(llamadas).toEqual(['lento', 'bien']);
    expect(r.datos_usados.modelo_que_respondio).toBe('openai-compatible:bien');
  });

  it('si TODOS fallan, responde el redactor determinista: respuesta útil, sin avisos de error para el usuario', async () => {
    const r = await orquestador(
      cadena('sin-cupo', ['caido', 'lento']),
    ).responder({ mensaje: '¿Qué es la antracnosis?' });
    expect(llamadas).toEqual(['sin-cupo', 'caido', 'lento']);
    expect(
      (r.datos_usados.modelo as { origen_respuesta: string }).origen_respuesta,
    ).toBe('borrador_sin_modelo');
    expect(r.respuesta.length).toBeGreaterThan(40);
    expect(r.respuesta).toMatch(/antracnosis/i);
    expect(r.respuesta).not.toMatch(/429|500|error|no disponible|modelo/i);
    expect(r.datos_usados.error_modelo).toBeDefined(); // queda registrado para el equipo, no para el usuario
  });

  it('una clave inválida (401) no prueba los demás modelos, pero el usuario igual recibe la respuesta del redactor', async () => {
    const r = await orquestador(cadena('clave-mala', ['bien'])).responder({
      mensaje: '¿Qué es la antracnosis?',
    });
    expect(llamadas).toEqual(['clave-mala']);
    expect(
      (r.datos_usados.modelo as { origen_respuesta: string }).origen_respuesta,
    ).toBe('borrador_sin_modelo');
    expect(r.respuesta).toMatch(/antracnosis/i);
  });
});
