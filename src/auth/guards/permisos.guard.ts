import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISOS_KEY } from './permisos.decorator';

@Injectable()
export class PermisosGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const req = this.reflector.getAllAndOverride<string[]>(PERMISOS_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!req || req.length === 0) return true;
    const { user } = ctx.switchToHttp().getRequest();
    if (user?.rol?.toUpperCase() === 'ADMINISTRADOR') return true;
    if (!user || !req.some((p) => user.permisos?.includes(p))) {
      throw new ForbiddenException('No tienes permiso para realizar esta acción');
    }
    return true;
  }
}
