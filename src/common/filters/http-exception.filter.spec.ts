import { BadRequestException, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { HttpExceptionFilter, traducirErrorBd } from './http-exception.filter';

function errorBd(
  code: string,
  constraint?: string,
  message = 'new row for relation "fito_afectaciones" violates check constraint',
) {
  return new QueryFailedError(
    'INSERT INTO fito_afectaciones ...',
    [],
    Object.assign(new Error(message), { code, constraint }),
  );
}

function responder(excepcion: unknown) {
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const host: any = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({
        method: 'POST',
        url: '/api/v1/x?q=secreto',
        originalUrl: '/api/v1/x?q=secreto',
      }),
    }),
  };
  const f = new HttpExceptionFilter();
  (f as any).logger = { error: jest.fn(), warn: jest.fn() };
  f.catch(excepcion, host);
  return {
    status: res.status.mock.calls[0][0],
    cuerpo: res.json.mock.calls[0][0],
    log: (f as any).logger,
  };
}

describe('HttpExceptionFilter', () => {
  it('INC-09: el error del disparador (detección anulada) es 409 con mensaje claro y sin SQL', () => {
    const { status, cuerpo } = responder(
      errorBd(
        '23514',
        'chk_fito_deteccion_anulada',
        'La detección está anulada',
      ),
    );
    expect(status).toBe(409);
    expect(cuerpo.message).toMatch(/anulada/);
    expect(JSON.stringify(cuerpo)).not.toMatch(
      /INSERT|fito_afectaciones|constraint/,
    );
  });

  it('traduce restricciones, claves foráneas, duplicados y formatos', () => {
    expect(traducirErrorBd(errorBd('23514', 'chk_fito_misma_planta'))).toEqual({
      status: 409,
      message: 'El evento debe ser de la misma planta que la detección',
    });
    expect(traducirErrorBd(errorBd('23503'))?.status).toBe(409);
    expect(traducirErrorBd(errorBd('23505'))).toEqual({
      status: 409,
      message: 'Ese registro ya existe',
    });
    expect(traducirErrorBd(errorBd('22P02'))?.status).toBe(400);
    expect(traducirErrorBd(errorBd('XX000'))).toBeNull();
    expect(traducirErrorBd(new Error('otro'))).toBeNull();
  });

  it('un error desconocido es 500 genérico; la traza solo va al log', () => {
    const { status, cuerpo, log } = responder(
      new Error('ECONNRESET en C:\\ruta\\secreta.ts:12'),
    );
    expect(status).toBe(500);
    expect(cuerpo.message).toBe('Error interno del servidor');
    expect(log.error).toHaveBeenCalled();
  });

  it('los 4xx van al log como aviso de una línea, sin la consulta (?q=…)', () => {
    const { log } = responder(new BadRequestException('x'));
    expect(log.warn).toHaveBeenCalledWith('POST /api/v1/x → 400');
    expect(log.error).not.toHaveBeenCalled();
  });

  it('mensajes de Express/Nest en inglés pasan a español', () => {
    expect(
      responder(
        new BadRequestException('Unexpected token } in JSON at position 10'),
      ).cuerpo.message,
    ).toBe('El cuerpo de la petición no es un JSON válido');
    expect(
      responder(new NotFoundException('Cannot GET /api/v1/nada')).cuerpo
        .message,
    ).toBe('Ruta no encontrada');
    expect(
      responder(
        new BadRequestException(
          'Validation failed (numeric string is expected)',
        ),
      ).cuerpo.message,
    ).toBe('El identificador debe ser un número entero');
  });

  it('cuerpo demasiado grande (body-parser) → 413 en español, no 500', () => {
    const e = Object.assign(new Error('request entity too large'), {
      type: 'entity.too.large',
      status: 413,
    });
    const { status, cuerpo } = responder(e);
    expect(status).toBe(413);
    expect(cuerpo.message).toBe('La petición es demasiado grande');
  });
});
