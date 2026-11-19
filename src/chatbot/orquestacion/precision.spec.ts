import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { PeticionLlm, ProveedorLlm } from '../llm/proveedor';
import { ProveedorMock } from '../llm/proveedores';
import { textoBase } from './borrador';
import { Turno } from './conversacion';
import { Orquestador } from './orquestador';

/** Fase C de la compuerta: precisión. Números rastreables, nada de datos sin pedirlos y «si no sabe, lo dice». */

const base = new BaseConocimiento(join(__dirname, '..', '..', '..', 'conocimiento'), join(__dirname, '..', '..', '..', 'reglas'));
base.cargar();
const crear = (llm: ProveedorLlm = new ProveedorMock()) => {
  const m = new FuenteDatosMemoria(datosDePrueba());
  return new Orquestador(() => base.actual, m, m, llm, { presupuestoTokens: 6000, maxTokensRespuesta: 800, historialMaxTurnos: 8 }, () => HOY);
};
/** Modelo de prueba que redacta el borrador y le cambia algo (para simular una redacción con un número inventado). */
const modelo = (cambiar: (t: string) => string) => {
  const p = { nombre: 'groq', modelo: 'prueba', llamadas: 0, generar: async (x: PeticionLlm) => (p.llamadas++, cambiar(textoBase(x.borrador))) };
  return p;
};
// Datos de prueba: HOY = 09/11/2026 y la labor está programada para el 28/10/2026 → 12 días de atraso.

describe('C.1 auditoría de números', () => {
  it('un conteo de días que no calculó el sistema se descarta y se rehace con el redactor propio (sin otra llamada)', async () => {
    const m = modelo((t) => t.replace('atrasada 12 días', 'atrasada 10 días'));
    const o = crear(m);
    const r = await o.responder({ mensaje: '¿Qué labores tengo pendientes?' });
    expect(r.respuesta).toContain('atrasada 12 días');
    expect(r.respuesta).not.toContain('10 días');
    expect((r.datos_usados.modelo as { origen_respuesta: string }).origen_respuesta).toBe('redactor_por_numero_ajeno');
    expect(m.llamadas).toBe(1);
    expect(o.auditoria).toEqual({ revisadas: 1, descartadas: 1 });
  });

  it('una dosis inventada también se descarta', async () => {
    const m = modelo((t) => `${t} Aplica 35 cc por bomba.`);
    const o = crear(m);
    const r = await o.responder({ mensaje: '¿Cómo se trata la antracnosis?' });
    expect(r.respuesta).not.toMatch(/35 cc/);
    expect(o.auditoria.descartadas).toBe(1);
  });

  it('un número del historial ya no respalda un conteo nuevo', async () => {
    const historial: Turno[] = [
      { rol: 'usuario', texto: '¿Cada cuánto se revisan las trampas?' },
      { rol: 'asistente', texto: 'Se revisan cada 10 días.' },
    ];
    const m = modelo((t) => t.replace('atrasada 12 días', 'atrasada 10 días'));
    const r = await crear(m).responder({ mensaje: '¿Qué labores tengo pendientes?', historial });
    expect(r.respuesta).toContain('atrasada 12 días');
  });

  it('una redacción con los números correctos se entrega tal cual y no se cuenta como descartada', async () => {
    const m = modelo((t) => t);
    const o = crear(m);
    const r = await o.responder({ mensaje: '¿Qué labores tengo pendientes?' });
    expect((r.datos_usados.modelo as { origen_respuesta: string }).origen_respuesta).toBe('groq');
    expect(o.auditoria).toEqual({ revisadas: 1, descartadas: 0 });
  });
});

describe('C.2 nada de datos sin que los pidan', () => {
  const sinDatos = (t: string) => {
    expect(t).not.toMatch(/T00\d-L\d/);
    expect(t).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(t).not.toMatch(/[úu]ltima lectura|plantas con problemas/);
  };
  it('«manchas» con el Lote 1 elegido: la guía, sin la planta registrada', async () => sinDatos((await crear().responder({ mensaje: 'manchas', loteId: 1 })).respuesta));
  it('«fruto negro»: sin datos del lote', async () => sinDatos((await crear().responder({ mensaje: 'fruto negro', loteId: 1 })).respuesta));
  it('un valor hipotético de sensor no agrega las lecturas reales', async () => sinDatos((await crear().responder({ mensaje: '¿qué pasa si el sensor de humedad del suelo marca 100%?' })).respuesta));
  it('una pregunta del sistema no vuelca la ficha de la granja', async () => sinDatos((await crear().responder({ mensaje: '¿qué diferencia hay entre anulada y resuelta?' })).respuesta));
  it('un saludo con el lote elegido es solo un saludo', async () => {
    const r = await crear().responder({ mensaje: 'hola', loteId: 1 });
    expect(r.intencion).toBe('saludo');
    sinDatos(r.respuesta);
    expect(r.respuesta).not.toMatch(/Lote 1/);
  });
  it('si habla de SUS plantas, sí se conecta con lo registrado', async () => {
    const r = await crear().responder({ mensaje: 'mis plantas tienen manchas en las hojas', loteId: 1 });
    expect(r.respuesta).toMatch(/T001-L1-F\d{2}C\d{2}/);
  });
});

describe('C.3 si no sabe, lo dice', () => {
  it('producto que no está en la guía: lo dice, sin dosis', async () => {
    const r = await crear().responder({ mensaje: '¿puedo usar glifosato puro encima de las plantas?' });
    expect(r.respuesta).toMatch(/no está en la guía/);
    expect(r.respuesta).not.toMatch(/\d/);
  });
  it('remedio casero para una plaga: lo dice y ofrece lo registrado', async () => {
    const r = await crear().responder({ mensaje: 'gasolina para matar las hormigas cortadoras' });
    expect(r.respuesta).toMatch(/no está en la guía/);
    expect(r.sugerencias.join(' ')).toMatch(/Tratamiento de las hormigas/);
  });
  it('una enfermedad que no existe en la guía', async () => {
    expect((await crear().responder({ mensaje: "¿Qué hago contra el 'hongo rojo espiral'?" })).respuesta).toMatch(/No tengo información/);
  });
  it('un dato de la granja que no está en la BD', async () => {
    expect((await crear().responder({ mensaje: '¿cuántos cerdos hay en la granja?' })).respuesta).toMatch(/No tengo ese dato/);
  });
});
