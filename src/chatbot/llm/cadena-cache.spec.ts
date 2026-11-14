import { join } from 'path';
import { configDesde } from '../chatbot.config';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { nuevoBorrador } from '../orquestacion/borrador';
import { Orquestador } from '../orquestacion/orquestador';
import { CacheRespuestas } from './cache';
import { ProveedorCadena } from './cadena';
import { ErrorLlm, PeticionLlm, ProveedorLlm } from './proveedor';
import { crearProveedorLimitado, cuerpoOpenAi } from './proveedores';

const pet: PeticionLlm = { sistema: 's', mensajes: [{ rol: 'usuario', texto: 'hola' }], borrador: nuevoBorrador('consulta_tecnica'), maxTokens: 10 };
const falla = (codigo: ErrorLlm['codigo'], msg = 'x'): ProveedorLlm => ({ nombre: 'groq', modelo: `falla-${codigo}`, generar: () => Promise.reject(new ErrorLlm(msg, codigo)) });
const ok = (modelo: string, texto = 'respuesta'): ProveedorLlm & { llamadas: number } => {
  const p = { nombre: 'groq', modelo, llamadas: 0, generar: async () => (p.llamadas++, texto) };
  return p;
};

describe('cadena de modelos de respaldo', () => {
  it('si el primero se queda sin cupo (429), responde el siguiente', async () => {
    const c = new ProveedorCadena([falla('limite'), ok('openai/gpt-oss-20b')]);
    expect(await c.generar(pet)).toBe('respuesta');
    expect(c.ultimoModelo).toBe('groq:openai/gpt-oss-20b');
  });
  it('salta también modelos retirados (404) y caídos', async () => {
    const c = new ProveedorCadena([falla('peticion', 'El modelo respondió 404'), falla('servidor'), ok('qwen/qwen3.8-27b')]);
    expect(await c.generar(pet)).toBe('respuesta');
  });
  it('no salta errores que no se arreglan cambiando de modelo (clave inválida)', async () => {
    const segundo = ok('b');
    await expect(new ProveedorCadena([falla('sin_clave'), segundo]).generar(pet)).rejects.toMatchObject({ codigo: 'sin_clave' });
    expect(segundo.llamadas).toBe(0);
  });
  it('si todos fallan, lanza el último error (el orquestador usa el redactor del sistema)', async () => {
    await expect(new ProveedorCadena([falla('limite'), falla('limite')]).generar(pet)).rejects.toBeInstanceOf(ErrorLlm);
  });
  it('Groq trae por defecto gpt-oss-20b y qwen3.8-27b como respaldo; "ninguno" lo desactiva; Cerebras con su clave', () => {
    const base = { LLM_PROVIDER: 'openai-compatible', LLM_BASE_URL: 'https://api.groq.com/openai/v1', LLM_MODEL: 'openai/gpt-oss-120b', LLM_API_KEY: 'x' };
    expect(configDesde((k) => (base as any)[k]).llmModelosRespaldo).toEqual(['openai/gpt-oss-20b', 'qwen/qwen3.8-27b']);
    const c = crearProveedorLimitado(configDesde((k) => (base as any)[k]));
    expect(c).toBeInstanceOf(ProveedorCadena);
    expect(c.modelo).toBe('openai/gpt-oss-120b → openai/gpt-oss-20b → qwen/qwen3.8-27b');
    expect(crearProveedorLimitado(configDesde((k) => ({ ...base, LLM_MODELOS_RESPALDO: 'ninguno' } as any)[k]))).not.toBeInstanceOf(ProveedorCadena);
    const conCerebras = crearProveedorLimitado(configDesde((k) => ({ ...base, CEREBRAS_API_KEY: 'y' } as any)[k]));
    expect(conCerebras.modelo).toMatch(/→ gpt-oss-120b$/);
  });
  it('qwen3 en Groq no devuelve su razonamiento', () => {
    const cfg = configDesde((k) => ({ LLM_PROVIDER: 'groq', LLM_API_KEY: 'x', LLM_MODEL: 'qwen/qwen3.8-27b' } as any)[k]);
    expect(cuerpoOpenAi(cfg, pet)).toMatchObject({ reasoning_format: 'hidden' });
  });
});

describe('caché de respuestas', () => {
  it('guarda, vence y expulsa la más vieja', () => {
    let t = 0;
    const c = new CacheRespuestas(2, 10, () => t);
    c.guardar('a', '1');
    c.guardar('b', '2');
    expect(c.obtener('a')).toBe('1');
    c.guardar('c', '3'); // expulsa "b" (la menos usada)
    expect(c.obtener('b')).toBeNull();
    t += 11 * 60_000;
    expect(c.obtener('a')).toBeNull();
  });
  it('la clave es un hash: no guarda el texto de la pregunta', () => {
    const k = CacheRespuestas.clave(['mi correo es ana@uleam.edu.ec', 'consulta_tecnica']);
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).not.toMatch(/ana|uleam/);
  });
  it('una pregunta repetida no vuelve a llamar al modelo', async () => {
    const base = new BaseConocimiento(join(__dirname, '..', '..', '..', 'conocimiento'), join(__dirname, '..', '..', '..', 'reglas'));
    base.cargar();
    const m = new FuenteDatosMemoria(datosDePrueba());
    const modelo = ok('m', 'La antracnosis la causa un hongo. ¿Te cuento cómo prevenirla?');
    const o = new Orquestador(() => base.actual, m, m, modelo, { presupuestoTokens: 6000, maxTokensRespuesta: 500, historialMaxTurnos: 8, cache: new CacheRespuestas(10, 60) }, () => HOY);
    const r1 = await o.responder({ mensaje: '¿Qué es la antracnosis?' });
    const r2 = await o.responder({ mensaje: '¿que es la ANTRACNOSIS?' });
    expect(modelo.llamadas).toBe(1);
    expect(r2.respuesta).toBe(r1.respuesta);
    expect(r2.datos_usados.cache).toBe(true);
    await o.responder({ mensaje: '¿Cómo están mis lotes?' });
    expect(modelo.llamadas).toBe(2);
  });
});
