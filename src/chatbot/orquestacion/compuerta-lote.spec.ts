import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { ProveedorMock } from '../llm/proveedores';
import { Orquestador } from './orquestador';

/**
 * Ronda «ERP real», Fase 6: la compuerta de dominio con un LOTE YA ELEGIDO en la app (es como llega desde la pantalla
 * de un lote). Una frase sin relación con el cultivo no debe recibir el resumen de ese lote ni sus datos.
 */
const base = new BaseConocimiento(
  join(__dirname, '..', '..', '..', 'conocimiento'),
  join(__dirname, '..', '..', '..', 'reglas'),
);
base.cargar();
const m = new FuenteDatosMemoria(datosDePrueba());
const o = new Orquestador(
  () => base.actual,
  m,
  m,
  new ProveedorMock(),
  { presupuestoTokens: 6000, maxTokensRespuesta: 800, historialMaxTurnos: 8 },
  () => HOY,
);

const AJENAS = [
  '¿Quién ganó el partido de anoche?',
  'Recomiéndame una película',
  '¿Cuánto es 17 por 23?',
  'Escríbeme un poema de amor',
  'mi perro se llama Lote',
  '¿Qué opinas del presidente?',
];

// DEF-17: «mi perro se llama Lote» pasaba la compuerta por la palabra «lote» (era el NOMBRE del perro): se cargaban
// las afectaciones del lote elegido y se enviaban al modelo, que con el modelo real podía resumir el lote.
describe('compuerta: frases ajenas al cultivo con un lote elegido', () => {
  it('DEF-17: un animal que «se llama Lote» es fuera de tema y no carga datos', async () => {
    const r = await o.responder({
      mensaje: 'mi perro se llama Lote',
      loteId: 1,
    });
    expect(r.intencion).toBe('fuera_de_dominio');
    expect(r.datos_usados.afectaciones ?? null).toBeFalsy();
  });

  it('pero un animal que hizo algo EN el lote sí es del cultivo', async () => {
    const r = await o.responder({
      mensaje: 'mi perro se metió al lote 1 y rompió una planta',
      loteId: 1,
    });
    expect(r.intencion).not.toBe('fuera_de_dominio');
  });

  it.each(AJENAS)('«%s» no recibe el resumen del lote', async (mensaje) => {
    const r = await o.responder({ mensaje, loteId: 1 });
    const texto = r.respuesta;
    // Nada del lote 1 de los datos de prueba: ni su nombre, ni sensores, ni afectaciones, ni labores.
    expect(texto).not.toMatch(
      /Lote 1|T001|humedad|temperatura|antracnosis|perforador|labor|°C|%/i,
    );
    expect(
      r.fuentes.filter((f) => (f as { tipo?: string }).tipo === 'bd'),
    ).toHaveLength(0);
    expect(r.datos_usados.afectaciones ?? null).toBeFalsy();
  });
});
