import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { CacheRespuestas } from '../llm/cache';
import { PeticionLlm, ProveedorLlm } from '../llm/proveedor';
import { textoBase } from './borrador';
import { Orquestador } from './orquestador';
import { construirPeticion } from './prompt';
import { nuevoBorrador } from './borrador';

/**
 * Fase B de la compuerta: en el teléfono (18/11) Anona dijo «19 días de retraso» sobre una labor del 28/10 y «hace 21
 * días» sobre una lectura del 26/10, cuentas que dan el 16/11. Estas pruebas fallan si un conteo de días se desvía del
 * real, si «hoy» no es el de Ecuador en el momento de responder, o si una respuesta con conteos sobrevive al cambio de día.
 */

const base = new BaseConocimiento(join(__dirname, '..', '..', '..', 'conocimiento'), join(__dirname, '..', '..', '..', 'reglas'));
base.cargar();

/** Días calendario entre dos fechas «AAAA-MM-DD», calculados aparte (sin el código del chatbot). */
const diasReales = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

function orquestador(reloj: () => Date, llm?: ProveedorLlm, cache?: CacheRespuestas) {
  const m = new FuenteDatosMemoria(datosDePrueba());
  const mock: ProveedorLlm = { nombre: 'mock', modelo: 'mock', generar: async (p) => textoBase(p.borrador) };
  return new Orquestador(() => base.actual, m, m, llm ?? mock, { presupuestoTokens: 6000, maxTokensRespuesta: 800, historialMaxTurnos: 8, cache }, reloj);
}

describe('fechas: los conteos de días son los reales', () => {
  // La labor de prueba está programada para el 28/10/2026; la última lectura de Norte A es del 26/10/2026 06:00.
  for (const dia of ['2026-11-09', '2026-11-16', '2026-11-18', '2026-11-30']) {
    it(`labor del 28/10 consultada el ${dia}: atrasada ${diasReales('2026-10-28', dia)} días`, async () => {
      const r = await orquestador(() => new Date(`${dia}T12:00:00-05:00`)).responder({ mensaje: '¿Qué labores tengo pendientes?' });
      expect(r.respuesta).toContain(`atrasada ${diasReales('2026-10-28', dia)} días`);
    });
    it(`lectura del 26/10 consultada el ${dia}: hace ${diasReales('2026-10-26', dia)} días`, async () => {
      const r = await orquestador(() => new Date(`${dia}T12:00:00-05:00`)).responder({ mensaje: 'Temperatura del lote Norte A' });
      expect(r.respuesta).toContain(`hace ${diasReales('2026-10-26', dia)} días`);
    });
  }

  it('«hoy» es el día de Ecuador: a las 22:00 del 18/11 (03:00 UTC del 19/11) sigue siendo 18/11', async () => {
    const r = await orquestador(() => new Date('2026-11-19T03:00:00Z')).responder({ mensaje: '¿Qué labores tengo pendientes?' });
    expect(r.respuesta).toContain(`atrasada ${diasReales('2026-10-28', '2026-11-18')} días`);
  });

  it('«hoy» se toma al responder, no al arrancar: el mismo orquestador cuenta un día más al día siguiente', async () => {
    let ahora = new Date('2026-11-18T09:00:00-05:00');
    const o = orquestador(() => ahora);
    expect((await o.responder({ mensaje: '¿Qué labores tengo pendientes?' })).respuesta).toContain('atrasada 21 días');
    ahora = new Date('2026-11-19T09:00:00-05:00');
    expect((await o.responder({ mensaje: '¿Qué labores tengo pendientes?' })).respuesta).toContain('atrasada 22 días');
  });

  it('el modelo recibe la fecha de hoy y la orden de no recalcular los días', () => {
    const p = construirPeticion(base.actual, nuevoBorrador('labores_pendientes'), 'labores', [], 6000, 500, undefined, '18/11/2026');
    const ultimo = p.peticion.mensajes[p.peticion.mensajes.length - 1].texto;
    expect(ultimo).toContain('18/11/2026');
    expect(ultimo).toMatch(/no los recalcules/);
  });
});

describe('caché: una respuesta con conteos de días no se sirve otro día', () => {
  /** Modelo de prueba (no «mock», para que pase por la caché): devuelve el texto base del borrador. */
  const modelo = () => {
    const p = { nombre: 'groq', modelo: 'eco', llamadas: 0, generar: async (x: PeticionLlm) => (p.llamadas++, textoBase(x.borrador)) };
    return p;
  };

  it('mismo día: se sirve de la caché; al día siguiente, con la caché llena, se recalcula', async () => {
    let ahora = new Date('2026-11-16T10:00:00-05:00');
    const m = modelo();
    const cache = new CacheRespuestas(50, 720, () => ahora.getTime());
    const o = orquestador(() => ahora, m, cache);
    const r1 = await o.responder({ mensaje: '¿Qué labores tengo pendientes?' });
    expect(r1.respuesta).toContain('atrasada 19 días');
    const r2 = await o.responder({ mensaje: '¿Qué labores tengo pendientes?' });
    expect(r2.datos_usados.cache).toBe(true);
    expect(m.llamadas).toBe(1);
    // Pasan dos días (como en la captura del 18/11) sin vaciar la caché.
    ahora = new Date('2026-11-18T10:05:00-05:00');
    const r3 = await o.responder({ mensaje: '¿Qué labores tengo pendientes?' });
    expect(r3.datos_usados.cache).toBeUndefined();
    expect(r3.respuesta).toContain('atrasada 21 días');
    expect(r3.respuesta).not.toContain('19 días');
    expect(m.llamadas).toBe(2);
  });

  it('una respuesta con datos de la BD vive poco (30 min) aunque la caché general dure 12 h', async () => {
    let ahora = new Date('2026-11-18T08:00:00-05:00');
    const m = modelo();
    const o = orquestador(() => ahora, m, new CacheRespuestas(50, 720, () => ahora.getTime()));
    await o.responder({ mensaje: '¿Qué labores tengo pendientes?' });
    ahora = new Date('2026-11-18T08:20:00-05:00');
    expect((await o.responder({ mensaje: '¿Qué labores tengo pendientes?' })).datos_usados.cache).toBe(true);
    ahora = new Date('2026-11-18T08:45:00-05:00');
    expect((await o.responder({ mensaje: '¿Qué labores tengo pendientes?' })).datos_usados.cache).toBeUndefined();
    expect(m.llamadas).toBe(2);
  });

  it('una respuesta solo de la guía sí dura lo de la caché general (el mismo día)', async () => {
    let ahora = new Date('2026-11-18T08:00:00-05:00');
    const m = modelo();
    const o = orquestador(() => ahora, m, new CacheRespuestas(50, 720, () => ahora.getTime()));
    await o.responder({ mensaje: '¿Cómo se previene la antracnosis?' });
    ahora = new Date('2026-11-18T15:00:00-05:00');
    expect((await o.responder({ mensaje: '¿Cómo se previene la antracnosis?' })).datos_usados.cache).toBe(true);
    expect(m.llamadas).toBe(1);
  });
});
