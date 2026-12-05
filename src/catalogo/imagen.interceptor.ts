import { BadRequestException, CallHandler, ExecutionContext, Injectable, NestInterceptor, PayloadTooLargeException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Observable } from 'rxjs';
import { BYTES_MAXIMO_IMAGEN } from './imagen-catalogo';

/** Lo que deja multer (en memoria) en @UploadedFile(). */
export interface ArchivoSubido {
  buffer: Buffer;
  size: number;
  originalname: string;
  mimetype: string;
}

/**
 * Lee el campo «archivo» de un multipart/form-data, en memoria y con límites (un solo archivo, 5 MB).
 * Los errores de multer salen en inglés; aquí se dejan en el mismo vocabulario del módulo (400 y 413).
 */
@Injectable()
export class ImagenInterceptor implements NestInterceptor {
  private readonly interno: NestInterceptor = new (FileInterceptor('archivo', {
    // busboy da por pasado el límite al alcanzarlo: con +1 un archivo de 5 MB justos se acepta y uno de 5 MB + 1 byte no.
    limits: { fileSize: BYTES_MAXIMO_IMAGEN + 1, files: 1, fields: 5, parts: 6 },
  }))();

  async intercept(ctx: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    try {
      return await this.interno.intercept(ctx, next);
    } catch (e) {
      if (e instanceof PayloadTooLargeException) throw new PayloadTooLargeException('La imagen pesa más de 5 MB');
      if (e instanceof BadRequestException) throw new BadRequestException('Envía una sola imagen, en el campo «archivo»');
      throw e;
    }
  }
}
