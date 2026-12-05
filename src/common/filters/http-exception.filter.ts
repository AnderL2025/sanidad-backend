import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';

/** Mensajes claros para las reglas que hace cumplir la base (disparador y restricciones de fito_afectaciones). */
const MENSAJES_RESTRICCION: Record<string, string> = {
  chk_fito_deteccion_anulada:
    'La afectación está anulada: ya no admite cambios',
  chk_fito_sigue_deteccion:
    'El evento debe pertenecer a una detección existente',
  chk_fito_misma_planta:
    'El evento debe ser de la misma planta que la detección',
  chk_fito_tipo_catalogo:
    'La ficha del catálogo no corresponde al tipo de registro',
  chk_fito_tarea_del_lote: 'La labor es de otro lote',
  chk_fito_evento: 'Faltan datos obligatorios para este tipo de registro',
  chk_fito_dosis: 'La dosis necesita un insumo',
  fk_fito_planta_del_lote: 'La planta no pertenece a ese lote',
};

/**
 * Traduce un error de la base a una respuesta HTTP sin exponer SQL, tablas ni columnas.
 * Devuelve null si no es un error de datos conocido (sigue siendo 500).
 */
export function traducirErrorBd(
  e: unknown,
): { status: number; message: string } | null {
  if (!(e instanceof QueryFailedError)) return null;
  const d =
    (e as unknown as { driverError?: { code?: string; constraint?: string } })
      .driverError ?? {};
  const porRestriccion = d.constraint
    ? MENSAJES_RESTRICCION[d.constraint]
    : undefined;
  switch (d.code) {
    case '23514': // check_violation (también la lanza el disparador)
      return {
        status: HttpStatus.CONFLICT,
        message:
          porRestriccion ?? 'El registro no cumple las reglas de la bitácora',
      };
    case '23503': // foreign_key_violation
      return {
        status: HttpStatus.CONFLICT,
        message:
          porRestriccion ??
          'El registro hace referencia a datos que no existen',
      };
    case '23505': // unique_violation
      return { status: HttpStatus.CONFLICT, message: 'Ese registro ya existe' };
    case '23502': // not_null_violation
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Falta un dato obligatorio',
      };
    case '22P02': // invalid_text_representation
    case '22003': // numeric_value_out_of_range
    case '22007': // invalid_datetime_format
    case '22008': // datetime_field_overflow
    case '22001': // string_data_right_truncation
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Uno de los datos tiene un formato o tamaño no válido',
      };
    default:
      return null;
  }
}

/** Mensajes en inglés que genera Express/Nest antes de llegar a nuestro código. */
function enEspanol(
  status: number,
  message: string | string[],
): string | string[] {
  const es = (h: HttpStatus) => status === (h);
  if (typeof message !== 'string') return message;
  if (
    es(HttpStatus.BAD_REQUEST) &&
    /JSON|Unexpected token|Unexpected end|Expected .* after/i.test(message)
  ) {
    return 'El cuerpo de la petición no es un JSON válido';
  }
  // Solo el texto en inglés de Express/Nest: un mensaje propio en español (p. ej. «La imagen pesa más de 5 MB») se respeta.
  if (es(HttpStatus.PAYLOAD_TOO_LARGE) && /too large/i.test(message))
    return 'La petición es demasiado grande';
  if (
    es(HttpStatus.NOT_FOUND) &&
    /^Cannot (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) /.test(message)
  )
    return 'Ruta no encontrada';
  if (
    es(HttpStatus.BAD_REQUEST) &&
    /^Validation failed \(numeric string is expected\)$/.test(message)
  ) {
    return 'El identificador debe ser un número entero';
  }
  if (
    es(HttpStatus.TOO_MANY_REQUESTS) &&
    /ThrottlerException|Too Many Requests/i.test(message)
  ) {
    return 'Demasiadas peticiones seguidas. Espera un momento e intenta de nuevo.';
  }
  return message;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const bd = traducirErrorBd(exception);
    // Errores del lector del cuerpo (body-parser): cuerpo demasiado grande, JSON roto, codificación. Traen su status 4xx.
    const lector = exception as { type?: unknown; status?: unknown };
    const delLector =
      !(exception instanceof HttpException) &&
      typeof lector?.type === 'string' &&
      lector.type.startsWith('entity.') &&
      typeof lector.status === 'number'
        ? lector.status
        : null;
    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : (bd?.status ?? delLector ?? HttpStatus.INTERNAL_SERVER_ERROR);

    // Texto o lista de textos, igual que el ERP: la app lo muestra tal cual.
    const cuerpo =
      exception instanceof HttpException ? exception.getResponse() : null;
    const crudo =
      typeof cuerpo === 'string'
        ? cuerpo
        : ((cuerpo as { message?: string | string[] } | null)?.message ??
          bd?.message ??
          (delLector === HttpStatus.PAYLOAD_TOO_LARGE
            ? 'La petición es demasiado grande'
            : delLector
              ? 'El cuerpo de la petición no es un JSON válido'
              : null) ??
          'Error interno del servidor');
    const message = enEspanol(status, crudo);

    // Solo en el servidor: sin cuerpo de la petición (puede llevar datos personales o la pregunta al chatbot).
    // La ruta va sin la consulta (?q=…). Los 4xx son avisos de una línea; los 5xx llevan la traza.
    const ruta = `${request.method} ${(request.originalUrl ?? request.url).split('?')[0]}`;
    if (status >= 500) {
      this.logger.error(
        ruta,
        exception instanceof Error ? exception.stack : String(exception),
      );
    } else {
      this.logger.warn(
        `${ruta} → ${status}${bd ? ` (BD ${(exception as { driverError?: { code?: string } }).driverError?.code})` : ''}`,
      );
    }

    response.status(status).json({
      statusCode: status,
      path: request.url,
      timestamp: new Date().toISOString(),
      message,
    });
  }
}
