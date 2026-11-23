import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface UsuarioSesion {
  id: number;
  nombres: string;
  apellidos: string;
  rol: string;
  permisos: string[];
  debe_cambiar_clave: boolean;
}

/** Lo que SesionGuard deja en la petición: el usuario de /auth/me y el Authorization original (para llamar al ERP). */
export interface PeticionConSesion {
  user: UsuarioSesion;
  authHeader: string;
}

/**
 * Valida la sesión con el backend-login (GET {AUTH_URL}/auth/me) reenviando el
 * mismo Authorization: Bearer que manda la app. Sanidad no conoce secretos ni firma tokens.
 * Deja el usuario en req.user y el header original en req.authHeader (para llamar al ERP).
 */
@Injectable()
export class SesionGuard implements CanActivate {
  private readonly log = new Logger('Sesion');
  constructor(private readonly config: ConfigService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const auth: string | undefined = req.headers?.authorization;
    if (!auth || !/^Bearer\s+\S+/i.test(auth)) throw new UnauthorizedException('Falta el token de sesión');

    const base = this.config.get<string>('AUTH_URL')!.replace(/\/+$/, '');
    let res: Response;
    try {
      res = await fetch(`${base}/auth/me`, {
        headers: { Authorization: auth, Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
    } catch (e) {
      this.log.error(`No se pudo contactar al servicio de login (${base}): ${(e as Error).message}`);
      throw new ServiceUnavailableException('El servicio de autenticación no responde');
    }
    if (res.status === 401) throw new UnauthorizedException('Token inválido o expirado');
    if (!res.ok) {
      this.log.error(`/auth/me respondió ${res.status}`);
      throw new ServiceUnavailableException('El servicio de autenticación no está disponible');
    }
    const u = (await res.json()) as Partial<UsuarioSesion>;
    if (!u || typeof u.id !== 'number') throw new ServiceUnavailableException('Respuesta inválida del servicio de autenticación');
    req.user = {
      id: u.id,
      nombres: u.nombres ?? '',
      apellidos: u.apellidos ?? '',
      rol: String(u.rol ?? ''),
      permisos: Array.isArray(u.permisos) ? u.permisos : [],
      debe_cambiar_clave: !!u.debe_cambiar_clave,
    } satisfies UsuarioSesion;
    req.authHeader = auth;
    return true;
  }
}
