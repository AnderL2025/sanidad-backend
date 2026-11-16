import { main } from './aceptacion';

/** Los casos de evaluacion/aceptacion.json (memoria + redactor propio) quedan como prueba permanente. */
describe('suite de aceptación (casos en memoria)', () => {
  it('pasan todos', async () => {
    const { resultados } = await main(['--solo-casos']);
    const fallos = resultados.filter((r) => !r.ok).map((r) => `${r.id} «${r.entrada}»: ${r.motivos.join('; ')}`);
    expect(fallos).toEqual([]);
    expect(resultados.length).toBeGreaterThanOrEqual(200);
  }, 300_000);
});
