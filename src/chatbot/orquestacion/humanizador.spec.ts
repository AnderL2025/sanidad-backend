import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { ProveedorMock } from '../llm/proveedores';
import { nuevoBorrador } from './borrador';
import { aplicarTrato, bloqueAProsa, humanizar, plurales, unirIntroducciones, variante } from './humanizador';
import { Orquestador } from './orquestador';
import { conArticulo } from './plan-comun';

const base = new BaseConocimiento(join(__dirname, '..', '..', '..', 'conocimiento'), join(__dirname, '..', '..', '..', 'reglas'));
const kb = base.cargar();
const cfg = kb.ajustes.humanizador;

describe('humanizador (redactor del sistema)', () => {
  it('convierte "Título:\\n- a\\n- b" en una frase con conector', () => {
    expect(bloqueAProsa('Síntomas:\n- Manchas negras.\n- Hojas secas.\n- Caída de frutos.', cfg.conectores)).toBe('Sus síntomas son: manchas negras, hojas secas y caída de frutos.');
  });
  it('las preguntas van en una sola frase, máximo 3', () => {
    expect(bloqueAProsa('Dígame:\n- ¿Uno?\n- ¿Dos?\n- ¿Tres?\n- ¿Cuatro?', {})).toBe('Dígame: ¿Uno? ¿Dos? ¿Tres?');
  });
  it('une una introducción con el bloque siguiente sin repetir el conector', () => {
    expect(unirIntroducciones(['Para prevenir la fumagina:', 'Como prevención: podas y limpieza.'])).toEqual(['Para prevenir la fumagina: podas y limpieza.']);
  });
  it('corrige plurales automáticos', () => {
    expect(plurales('1 tarea(s), 3 plaga(s), 2 detección(es) y 1 enfermedad(es)')).toBe('1 tarea, 3 plagas, 2 detecciones y 1 enfermedad');
  });
  it('trato tú por defecto; usted si se configura', () => {
    expect(aplicarTrato('¿Desea que le cuente más? Revise sus lotes si quiere.', cfg, 'tu')).toBe('¿Quieres que te cuente más? Revise tus lotes si quieres.');
    expect(aplicarTrato('¿Desea que le cuente más?', cfg, 'usted')).toBe('¿Desea que le cuente más?');
  });
  it('la variante es estable por pregunta y cambia entre preguntas', () => {
    const ops = ['a', 'b', 'c'];
    expect(variante(ops, 'hola')).toBe(variante(ops, 'hola'));
    expect(new Set(['hola', 'buenas', 'que tal', 'saludos', 'buen dia'].map((k) => variante(ops, k))).size).toBeGreaterThan(1);
  });
  it('recorta a lo esencial, ofrece ampliar y nunca recorta los avisos de seguridad', () => {
    const b = nuevoBorrador('consulta_tecnica');
    b.partes = ['Primera parte importante.', 'palabra '.repeat(120).trim() + '.'];
    b.advertencias = ['El clorpirifos está prohibido.'];
    const h = humanizar(b, kb.ajustes, 'x');
    expect(h.recortado).toBe(true);
    expect(h.texto).toMatch(/Primera parte importante/);
    expect(h.texto).toMatch(/El clorpirifos está prohibido/);
    expect(h.texto).not.toMatch(/palabra palabra/);
  });
  it('artículo según el nombre', () => {
    expect(conArticulo('Antracnosis')).toBe('la antracnosis');
    expect(conArticulo('Cuatzo')).toBe('el cuatzo');
    expect(conArticulo('Cochinilla harinosa')).toBe('la cochinilla harinosa');
  });
});

describe('respuestas del redactor: cortas, en tú, sin rótulos', () => {
  const m = new FuenteDatosMemoria(datosDePrueba());
  const o = new Orquestador(() => base.actual, m, m, new ProveedorMock(), { presupuestoTokens: 6000, maxTokensRespuesta: 1200, historialMaxTurnos: 8 }, () => HOY);
  it.each([
    'Hola', '¿Qué es la antracnosis?', '¿Cómo prevengo la antracnosis?', 'Mi planta está mal', '¿Qué labores tengo pendientes?',
    'Muéstrame el estado del lote 4', '¿Cada cuánto debo fumigar en el lote 3?', '¿Cómo está la humedad en el lote 1?', 'Muchas gracias',
    '¿Cuánto cuesta un iPhone?', 'tengo bichos en las flores', '¿Qué plantas tengo enfermas?',
  ])('"%s"', async (q) => {
    const r = await o.responder({ mensaje: q });
    expect(r.respuesta).not.toMatch(/¿Desea|\busted\b|\bIndique\b|\bEscriba\b|¿Quiere\b|\bsus lotes\b/);
    expect(r.respuesta).not.toMatch(/^[^\n]{2,40} – [^\n]{2,40}:$/m); // títulos con guion
    expect(r.respuesta).not.toMatch(/\((es|s)\)/);
    expect(r.respuesta.split(/\s+/).length).toBeLessThan(200);
    for (const p of r.respuesta.split(/\n\s*\n/)) expect(p.split(/\s+/).length).toBeLessThan(100);
  });
});

describe('identidad y trato (Fase 5 del pulido)', () => {
  it('el mensaje del modelo se presenta como asistente experta en guanábana y trata de tú por defecto', () => {
    const { construirPeticion } = require('./prompt');
    const p = construirPeticion(kb, nuevoBorrador('consulta_tecnica'), 'hola', [], 6000, 1000).peticion.sistema;
    expect(p).toMatch(/asistente experta en guanábana/);
    expect(p).toMatch(/Trata al usuario de tú/);
    expect(p).toMatch(/ingeniera agrónoma amable/);
    const usted = { ...kb, ajustes: { ...kb.ajustes, identidad: { ...kb.ajustes.identidad, trato: 'usted' } } };
    expect(construirPeticion(usted, nuevoBorrador('consulta_tecnica'), 'hola', [], 6000, 1000).peticion.sistema).toMatch(/Trata al usuario de usted/);
  });
  it('con trato usted, el redactor no convierte a tú', () => {
    const b = nuevoBorrador('saludo', { fija: true });
    const usted = { ...kb.ajustes, identidad: { ...kb.ajustes.identidad, trato: 'usted' } };
    expect(humanizar(b, usted, 'hola').texto).toMatch(/su asistente|le ayudo|¿Qué le|Pregúnteme/);
    expect(humanizar(b, kb.ajustes, 'hola').texto).toMatch(/tu asistente|te ayudo|Pregúntame/);
  });
});
