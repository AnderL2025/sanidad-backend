// @nestjs/config es ESM y Jest (CommonJS) no lo carga; aquí no se usa.
jest.mock('@nestjs/config', () => ({
  ConfigService: class ConfigService {},
  ConfigModule: class ConfigModule {},
}));
// El cálculo de avisos se reemplaza por uno que devuelve el «hoy» con el que lo llamaron.
jest.mock('./orquestacion/panel', () => {
  const real: object = jest.requireActual('./orquestacion/panel');
  return {
    ...real,
    calcularAvisos: jest.fn(
      (
        _kb: unknown,
        _d: unknown,
        _l: unknown,
        _lote: unknown,
        _a: unknown,
        hoy: Date,
      ) => Promise.resolve([{ hoy: hoy.toISOString() }]),
    ),
  };
});
import { ChatbotService } from './chatbot.service';
import { calcularAvisos } from './orquestacion/panel';

/**
 * DEF-16 (ronda ERP real, Fase 6): los avisos del panel («labor atrasada N días») se guardaban 60 s sin mirar el día.
 * Pedidos a las 23:59:30 y otra vez a las 00:00:10 (Ecuador), el segundo devolvía el conteo de AYER: el mismo tipo de
 * error que el «19 días de retraso» del 18/11. La caché corta se mantiene, pero nunca cruza la medianoche.
 */
describe('DEF-16: el panel no sirve conteos de días del día anterior', () => {
  const crear = () =>
    new ChatbotService(
      {
        cacheMaximo: 0,
        cacheMinutos: 0,
        cacheMinutosDatos: 30,
        presupuestoTokens: 6000,
        maxTokensRespuesta: 500,
        historialMaxTurnos: 8,
      } as never,
      { kb: {} } as never,
      {} as never,
      {} as never,
      { nombre: 'mock', modelo: 'mock', generar: () => Promise.resolve('') },
    );
  beforeEach(() => {
    jest.useFakeTimers();
    (calcularAvisos as jest.Mock).mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('dentro del mismo día usa la caché corta; al pasar la medianoche vuelve a calcular con el día nuevo', async () => {
    const s = crear();
    jest.setSystemTime(new Date('2026-11-27T23:59:30-05:00'));
    await s.avisos(1, 'Bearer a');
    jest.setSystemTime(new Date('2026-11-27T23:59:50-05:00'));
    await s.avisos(1, 'Bearer a');
    expect(calcularAvisos).toHaveBeenCalledTimes(1); // misma noche: caché
    jest.setSystemTime(new Date('2026-11-28T00:00:10-05:00'));
    const r = (await s.avisos(1, 'Bearer a')) as unknown as { hoy: string }[];
    expect(calcularAvisos).toHaveBeenCalledTimes(2);
    expect(r[0].hoy).toBe(new Date('2026-11-28T00:00:10-05:00').toISOString());
  });
});
