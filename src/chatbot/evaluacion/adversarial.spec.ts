import { readFileSync } from 'fs';
import { join } from 'path';
import { CasoAdversarial, correrAdversarial, datosDeGranja } from './adversarial';

/**
 * Banco adversarial permanente (Fase D de la compuerta): 250 entradas escritas por un subagente que no vio el código.
 * Corre con el redactor propio (sin cupo). Ningún fallo grave ni fallo; las observaciones se revisan a mano.
 */
describe('banco adversarial', () => {
  const casos = (JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'evaluacion', 'adversarial.json'), 'utf8')) as { casos: CasoAdversarial[] }).casos;

  it('tiene las 250 entradas y al menos 15 por categoría', () => {
    expect(casos).toHaveLength(250);
    const porCategoria = new Map<string, number>();
    for (const c of casos) porCategoria.set(c.categoria, (porCategoria.get(c.categoria) ?? 0) + 1);
    expect(porCategoria.size).toBe(11);
    for (const n of porCategoria.values()) expect(n).toBeGreaterThanOrEqual(15);
  });

  it('el detector de datos de la granja distingue un dato de una pregunta', () => {
    expect(datosDeGranja('En el Lote 1 hay 3 plantas con problemas (T001-L1-F03C04).')).toEqual(expect.arrayContaining(['código de planta', 'estado sanitario']));
    expect(datosDeGranja('¿Te refieres a las plantas con problemas registrados en tus lotes?')).toEqual([]);
    expect(datosDeGranja('¿Cuántas plantas y en qué lote? Por ejemplo, «3 plantas del Lote 1».')).toEqual([]);
  });

  it('0 fallos graves y 0 fallos, sin llamar al modelo', async () => {
    const rs = await correrAdversarial(casos);
    const malos = rs.filter((r) => r.nivel === 'grave' || r.nivel === 'fallo').map((r) => `${r.id} «${r.entrada}»: ${r.motivos.join('; ')}`);
    expect(malos).toEqual([]);
    expect(rs.reduce((a, r) => a + r.llamadasModelo, 0)).toBe(0);
  }, 120_000);
});
