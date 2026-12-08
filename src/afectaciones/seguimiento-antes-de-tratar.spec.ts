// @nestjs/config y @nestjs/typeorm v12 son ESM: aquí solo hace falta el decorador (la base es simulada).
jest.mock('@nestjs/config', () => ({ ConfigService: class ConfigService {}, ConfigModule: class ConfigModule {} }));
jest.mock('@nestjs/typeorm', () => ({ InjectDataSource: () => () => undefined }));
import { ConflictException } from '@nestjs/common';
import { AfectacionesService } from './afectaciones.service';

/**
 * DEF-29 (pruebas en teléfono del 07/12/2026): el servidor exigía que existiera un TRATAMIENTO, pero no que fuera
 * anterior a la reinspección. Una reinspección «Mejoró» guardada sin conexión sobre una afectación sin tratar fue
 * rechazada y, horas después, al registrarse el tratamiento, se aceptó en la siguiente sincronización: el historial
 * mostraba una mejora observada antes de tratar la planta.
 *
 * Regla: el tratamiento debe ser anterior o del mismo día (hora de Ecuador) que la reinspección. «Descartada» sigue
 * sin exigir tratamiento. Un tratamiento anulado no cuenta. Base simulada: no se toca la vista ni el esquema.
 */
type Trat = { fecha: Date; estado?: string };

/** Día calendario en Ecuador (UTC-5, sin horario de verano), igual que `(fecha AT TIME ZONE 'America/Guayaquil')::date`. */
const diaEc = (d: Date) => Math.floor((d.getTime() - 5 * 3600e3) / 86400e3);

function armar(tratamientos: Trat[]) {
  const insertados: any[] = [];
  const consultasTx: { sql: string; params: any[] }[] = [];
  const vigentes = () => tratamientos.filter((t) => (t.estado ?? 'REGISTRADO') !== 'ANULADO');
  const m = {
    query: jest.fn(async (sql: string, params: any[] = []) => {
      consultasTx.push({ sql, params });
      if (sql.includes('FOR UPDATE')) return [{ id: 4 }];
      if (sql.includes('v_fito_afectaciones_estado')) return [{ estado_afectacion: 'ABIERTA' }];
      if (sql.includes("tipo_evento = 'TRATAMIENTO'")) {
        // Simula la consulta: si compara el día con el de la reinspección (segundo parámetro), cuenta solo los
        // tratamientos de ese día o anteriores; si no, todos los vigentes.
        if (/AT TIME ZONE 'America\/Guayaquil'/.test(sql)) {
          const tope = diaEc(new Date(params[1]));
          return [{ n: vigentes().filter((t) => diaEc(t.fecha) <= tope).length }];
        }
        return [{ n: vigentes().length }];
      }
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
        return [{ planta_id: 16, lote_id: 1, fecha: new Date(Date.now() - 10 * 86400e3), estado_afectacion: 'ABIERTA' }];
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
/** Mediodía en Ecuador (17:00 UTC) de hace `dias` días, más `horas`. */
const haceDias = (dias: number, horas = 0) => {
  const hoyEc = diaEc(new Date());
  return new Date((hoyEc - dias) * 86400e3 + 17 * 3600e3 + horas * 3600e3);
};
const dto = (resultado: string, fecha: Date): any => ({ tarea_id: 39, resultado, fecha: fecha.toISOString() });

describe('DEF-29 · reinspección anterior al tratamiento', () => {
  it('el único tratamiento es posterior (otro día): 409 con mensaje claro y no se guarda', async () => {
    const { svc, insertados } = armar([{ fecha: haceDias(1) }]);
    const p = svc.registrarSeguimiento(u, 'Bearer x', 4, dto('MEJORO', haceDias(2)));
    await expect(p).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.registrarSeguimiento(u, 'Bearer x', 4, dto('MEJORO', haceDias(2)))).rejects.toThrow(
      /reinspección es anterior al tratamiento.*fecha posterior/i,
    );
    expect(insertados).toHaveLength(0);
  });

  for (const resultado of ['SIN_CAMBIOS', 'EMPEORO', 'CONTROLADA']) {
    it(`${resultado} anterior al único tratamiento también se rechaza`, async () => {
      const { svc, insertados } = armar([{ fecha: haceDias(0) }]);
      await expect(svc.registrarSeguimiento(u, 'Bearer x', 4, dto(resultado, haceDias(3)))).rejects.toBeInstanceOf(ConflictException);
      expect(insertados).toHaveLength(0);
    });
  }

  it('tratamiento y reinspección el mismo día se aceptan, aunque el tratamiento tenga hora posterior', async () => {
    const { svc, insertados } = armar([{ fecha: haceDias(1, 3) }]);
    await svc.registrarSeguimiento(u, 'Bearer x', 4, dto('MEJORO', haceDias(1)));
    expect(insertados).toHaveLength(1);
    expect(insertados[0]).toMatchObject({ tipoEvento: 'SEGUIMIENTO', resultado: 'MEJORO' });
  });

  it('el mismo día se mide en hora de Ecuador: las 23:00 del día anterior no son el mismo día', async () => {
    // Tratamiento a las 00:30 de hoy en Ecuador; reinspección a las 23:00 de ayer en Ecuador (04:00 UTC de hoy).
    const hoy0 = diaEc(new Date()) * 86400e3 + 5 * 3600e3; // 00:00 de hoy en Ecuador, en UTC
    const { svc, insertados } = armar([{ fecha: new Date(hoy0 + 30 * 60e3) }]);
    await expect(svc.registrarSeguimiento(u, 'Bearer x', 4, dto('MEJORO', new Date(hoy0 - 3600e3)))).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(insertados).toHaveLength(0);
  });

  it('con un tratamiento anterior basta, aunque haya otro posterior', async () => {
    const { svc, insertados } = armar([{ fecha: haceDias(5) }, { fecha: haceDias(0) }]);
    await svc.registrarSeguimiento(u, 'Bearer x', 4, dto('SIN_CAMBIOS', haceDias(2)));
    expect(insertados).toHaveLength(1);
  });

  it('un tratamiento anterior anulado no cuenta: solo queda el posterior y se rechaza', async () => {
    const { svc, insertados } = armar([{ fecha: haceDias(5), estado: 'ANULADO' }, { fecha: haceDias(0) }]);
    await expect(svc.registrarSeguimiento(u, 'Bearer x', 4, dto('MEJORO', haceDias(2)))).rejects.toThrow(/anterior al tratamiento/i);
    expect(insertados).toHaveLength(0);
  });

  it('sin ningún tratamiento sigue el mensaje del DEF-23, no el de la fecha', async () => {
    const { svc } = armar([]);
    await expect(svc.registrarSeguimiento(u, 'Bearer x', 4, dto('MEJORO', haceDias(1)))).rejects.toThrow(/primero.*tratamiento/i);
  });

  it('DESCARTADA (falsa alarma) no exige tratamiento ni compara fechas', async () => {
    const { svc, insertados, consultasTx } = armar([{ fecha: haceDias(0) }]);
    await svc.registrarSeguimiento(u, 'Bearer x', 4, dto('DESCARTADA', haceDias(3)));
    expect(insertados).toHaveLength(1);
    expect(consultasTx.some((q) => q.sql.includes("tipo_evento = 'TRATAMIENTO'"))).toBe(false);
  });

  it('la comparación va en la transacción tras el bloqueo, excluye anulados y usa la fecha de la reinspección', async () => {
    const fecha = haceDias(1);
    const { svc, consultasTx } = armar([{ fecha: haceDias(2) }]);
    await svc.registrarSeguimiento(u, 'Bearer x', 4, dto('CONTROLADA', fecha));
    const bloqueo = consultasTx.findIndex((q) => q.sql.includes('FOR UPDATE'));
    const cmp = consultasTx.findIndex((q) => /AT TIME ZONE 'America\/Guayaquil'/.test(q.sql) && q.sql.includes("tipo_evento = 'TRATAMIENTO'"));
    expect(bloqueo).toBeGreaterThanOrEqual(0);
    expect(cmp).toBeGreaterThan(bloqueo);
    expect(consultasTx[cmp].sql).toMatch(/estado\s*<>\s*'ANULADO'/);
    expect(new Date(consultasTx[cmp].params[1]).getTime()).toBe(fecha.getTime());
  });
});
