import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const rolesRequeridos = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!rolesRequeridos || rolesRequeridos.length === 0) return true;

    const { user } = context.switchToHttp().getRequest();
    // Compara sin importar mayúsculas/espacios (el login puede enviar "Docente" o "DOCENTE").
    const norm = (r: unknown) => String(r ?? '').trim().toUpperCase();
    if (!user || !rolesRequeridos.map(norm).includes(norm(user.rol))) {
      throw new ForbiddenException('No tienes permisos para realizar esta acción');
    }
    return true;
  }
}