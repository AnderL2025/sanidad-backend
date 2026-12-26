// @nestjs/config y @nestjs/typeorm v12 son ESM: aquí solo hace falta el decorador (la base es simulada).
jest.mock('@nestjs/config', () => ({ ConfigService: class ConfigService {}, ConfigModule: class ConfigModule {} }));
jest.mock('@nestjs/typeorm', () => ({ InjectDataSource: () => () => undefined }));
import { AfectacionesService } from './afectaciones.service';

/**
 * Ronda final (26/12/2026): los días de reinspección por severidad los configura el docente en Gestión Agronómica
 * (tabla reinspeccion_dias). Sanidad solo los lee y los entrega tal cual: ni los decide ni los escribe.
 */
describe('GET /fitosanitario/reinspeccion-dias', () => {
  function armar(filas: any[]) {
    const ds: any = { query: jest.fn(async () => filas) };
    return { svc: new AfectacionesService(ds, {} as any), ds };
  }

  it('devuelve lo que diga la tabla, sin valores propios', async () => {
    const { svc } = armar([
      { severidad: 'SEVERA', dias: 5 },
      { severidad: 'MODERADA', dias: 7 },
      { severidad: 'LEVE', dias: 15 },
    ]);
    await expect(svc.plazosReinspeccion()).resolves.toEqual([
      { severidad: 'SEVERA', dias: 5 },
      { severidad: 'MODERADA', dias: 7 },
      { severidad: 'LEVE', dias: 15 },
    ]);
  });

  it('solo lee: una consulta SELECT sobre reinspeccion_dias', async () => {
    const { svc, ds } = armar([]);
    await svc.plazosReinspeccion();
    expect(ds.query).toHaveBeenCalledTimes(1);
    const sql: string = ds.query.mock.calls[0][0];
    expect(sql).toMatch(/^\s*SELECT\b/i);
    expect(sql).toMatch(/FROM reinspeccion_dias/);
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });
});
