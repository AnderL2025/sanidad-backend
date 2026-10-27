import { SetMetadata } from '@nestjs/common';
export const PERMISOS_KEY = 'permisos';
/** El usuario debe tener AL MENOS UNO de estos permisos (los entrega /auth/me). */
export const Permisos = (...p: string[]) => SetMetadata(PERMISOS_KEY, p);
