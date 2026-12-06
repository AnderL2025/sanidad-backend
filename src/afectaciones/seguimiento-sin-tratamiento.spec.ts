// @nestjs/config y @nestjs/typeorm v12 son ESM: aquí solo hace falta el decorador (la base es simulada).
jest.mock('@nestjs/config', () => ({ ConfigService: class ConfigService {}, ConfigModule: class ConfigModule {} }));
jest.mock('@nestjs/typeorm', () => ({ InjectDataSource: () => () => undefined }));
import { ConflictException } from '@nestjs/common';
import { AfectacionesService } from './afectaciones.service';

/**
 * DEF-23 (prueba L3 en teléfono, 06/12/2026): un SEGUIMIENTO «Mejoró», «Sin cambios», «Empeoró» o «Controlada» sobre
 * una afectación que nunca recibió TRATAMIENTO la pasaba a EN_SEGUIMIENTO y la sacaba de «Por tratar» 15 días.
 * El servidor debe rechazarlo (409); «Descartada» (falsa alarma) sigue permitida sin tratamiento.
 * Base simulada: no se toca la vista ni el esquema compartido.
 */
function armar(tratamientos: number) {
  const insertados: any[] = [];
  const consultasTx: string[] = [];
  const m = {
    query: jest.fn(async (sql: string) => {
      consultasTx.push(sql);
      if (sql.includes('FOR UPDATE')) return [{ id: 4 }];
      if (sql.includes('v_fito_afectaciones_estado')) return [{ estado_afectacion: 'ABIERTA' }];
      if (sql.includes("tipo_evento = 'TRATAMIENTO'")) return [{ n: tratamientos }];
      return [];
    }),
    create: jest.fn((_e: any, d: any) => d),
    save: jest.fn(async (d: any) => {
      const e = { ...d, id: 100 + insertados.length };
      insertados.push(e);
      return e;
    }),
  };
  const ds: any = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes("d.tipo_evento = 'DETECCION'")) {
        return [{ planta_id: 16, lote_id: 1, fecha: new Date(Date.now() - 3 * 86400e3), estado_afectacion: 'ABIERTA' }];
      }
      return [];
    }),
    transaction: jest.fn(async (fn: any) => fn(m)),
    getRepository: jest.fn(() => ({ findOne: jest.fn(async () => null) })),
  };
  const erp: any = { obtenerTarea: jest.fn(async () => ({ id: 39, lote_id: 1, app_registro: 'SANIDAD', estado: 'EN_PROCESO' })) };
  const svc = new AfectacionesService(ds, erp);
  jest.spyOn(svc as any, 'respuesta').mockImplementation(async (e: any) => ({ evento: { id: e.id } }));
  return { svc, insertados, consultasTx };
}

const u: any = { id: 9, rol: 'ESTUDIANTE' };
const dto = (resultado: string): any => ({ tarea_id: 39, resultado, fecha: new Date().toISOString() });

describe('DEF-23 · seguimiento sobre una afectación sin tratamiento', () => {
  for (const resultado of ['MEJORO', 'SIN_CAMBIOS', 'EMPEORO', 'CONTROLADA']) {
    it(`${resultado} sin ningún tratamiento: 409 con un mensaje claro y no se guarda`, async () => {
      const { svc, insertados } = armar(0);
      const p = svc.registrarSeguimiento(u, 'Bearer x', 4, dto(resultado));
      await expect(p).rejects.toBeInstanceOf(ConflictException);
      await expect(svc.registrarSeguimiento(u, 'Bearer x', 4, dto(resultado))).rejects.toThrow(/primero.*tratamiento/i);
      expect(insertados).toHaveLength(0);
    });
  }

  it('DESCARTADA (falsa alarma) sin tratamiento se acepta', async () => {
    const { svc, insertados } = armar(0);
    await svc.registrarSeguimiento(u, 'Bearer x', 4, dto('DESCARTADA'));
    expect(insertados).toHaveLength(1);
    expect(insertados[0]).toMatchObject({ tipoEvento: 'SEGUIMIENTO', resultado: 'DESCARTADA' });
  });

  it('con un tratamiento vigente cualquier resultado se acepta', async () => {
    const { svc, insertados } = armar(1);
    await svc.registrarSeguimiento(u, 'Bearer x', 4, dto('MEJORO'));
    expect(insertados[0]).toMatchObject({ resultado: 'MEJORO' });
  });

  it('la comprobación va dentro de la transacción, después de bloquear la detección, y no cuenta tratamientos anulados', async () => {
    const { svc, consultasTx } = armar(1);
    await svc.registrarSeguimiento(u, 'Bearer x', 4, dto('CONTROLADA'));
    const bloqueo = consultasTx.findIndex((q) => q.includes('FOR UPDATE'));
    const cuenta = consultasTx.findIndex((q) => q.includes("tipo_evento = 'TRATAMIENTO'"));
    expect(bloqueo).toBeGreaterThanOrEqual(0);
    expect(cuenta).toBeGreaterThan(bloqueo);
    expect(consultasTx[cuenta]).toMatch(/estado\s*<>\s*'ANULADO'/);
  });
});
