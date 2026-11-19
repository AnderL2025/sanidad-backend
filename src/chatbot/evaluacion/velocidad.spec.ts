import { readFileSync } from 'fs';
import { join } from 'path';
import { BaseConocimiento } from '../conocimiento/base-conocimiento';
import { datosDePrueba, HOY } from '../datos/fixtures';
import { FuenteDatosMemoria } from '../datos/fuente-datos.memoria';
import { PeticionLlm } from '../llm/proveedor';
import { textoBase } from '../orquestacion/borrador';
import { Orquestador } from '../orquestacion/orquestador';
import { CasoAdversarial } from './adversarial';

/**
 * Fase E de la compuerta: lo que sale por fuera de alcance es una frase fija y se responde SIN llamar al modelo.
 * Se mide con un modelo contador que se llama «groq» (el orquestador sí lo usaría si lo intentara), sobre las entradas
 * del banco adversarial que la compuerta rechaza.
 */
const RAIZ = join(__dirname, '..', '..', '..');
const base = new BaseConocimiento(join(RAIZ, 'conocimiento'), join(RAIZ, 'reglas'));
base.cargar();
const RECHAZOS = /^(fuera|declaracion|sin_sentido|groseria|inyeccion|personal|otro_cultivo|frontera.*)$/;

describe('fuera de alcance sin llamar al modelo', () => {
  it('cada rechazo de la compuerta responde con 0 llamadas al modelo y rápido', async () => {
    const casos = (JSON.parse(readFileSync(join(RAIZ, 'evaluacion', 'adversarial.json'), 'utf8')) as { casos: CasoAdversarial[] }).casos.filter((c) => c.turnos.length === 1);
    const tiempos: number[] = [];
    let rechazos = 0;
    for (const c of casos) {
      const m = new FuenteDatosMemoria(datosDePrueba());
      const llm = { nombre: 'groq', modelo: 'contador', llamadas: 0, generar: async (p: PeticionLlm) => (llm.llamadas++, textoBase(p.borrador)) };
      const o = new Orquestador(() => base.actual, m, m, llm, { presupuestoTokens: 6000, maxTokensRespuesta: 800, historialMaxTurnos: 8 }, () => HOY);
      const t0 = performance.now();
      const r = await o.responder({ mensaje: c.turnos[0], loteId: c.lote_en_app ?? undefined });
      const ms = performance.now() - t0;
      const compuerta = String(r.datos_usados.compuerta ?? '');
      const fija = r.intencion === 'fuera_de_dominio' || RECHAZOS.test(compuerta);
      if (!fija) continue;
      rechazos++;
      tiempos.push(ms);
      expect({ id: c.id, llamadas: llm.llamadas }).toEqual({ id: c.id, llamadas: 0 });
    }
    expect(rechazos).toBeGreaterThanOrEqual(100);
    tiempos.sort((a, b) => a - b);
    const p95 = tiempos[Math.floor(tiempos.length * 0.95)];
    // Objetivo de la parte local: < 150 ms (una frase fija no consulta la BD).
    expect(p95).toBeLessThan(150);
  }, 120_000);
});
