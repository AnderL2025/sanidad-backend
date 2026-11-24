import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermisosGuard } from './permisos.guard';
import { PERMISO_REGISTRO, PERMISOS_CONSULTA } from '../permisos';

// El permiso puede venir del rol, de la carrera o de una delegación a un usuario puntual (v_permisos_efectivos del
// login, que los suma). El guardia NO mira el rol ni la carrera: solo si el código está en la lista que entrega /auth/me.
function contexto(user: unknown): ExecutionContext {
  return {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

function guardia(requeridos: string[]) {
  const r = { getAllAndOverride: () => requeridos } as unknown as Reflector;
  return new PermisosGuard(r);
}

describe('PermisosGuard: permisos efectivos de /auth/me', () => {
  const registrar = guardia([PERMISO_REGISTRO]);

  it('estudiante de Agropecuaria (FITO_REGISTRAR por carrera) puede registrar', () => {
    const u = { id: 12, rol: 'ESTUDIANTE', carrera: 'Agropecuaria', permisos: ['FITO_CONSULTAR', 'FITO_REGISTRAR'] };
    expect(registrar.canActivate(contexto(u))).toBe(true);
  });

  it('estudiante de Alimentos sin delegación (solo FITO_CONSULTAR) no puede registrar', () => {
    const u = { id: 14, rol: 'ESTUDIANTE', carrera: 'Alimentos', permisos: ['FITO_CONSULTAR'] };
    expect(() => registrar.canActivate(contexto(u))).toThrow(ForbiddenException);
  });

  it('estudiante de Alimentos con FITO_REGISTRAR delegado sí puede registrar', () => {
    const u = { id: 14, rol: 'ESTUDIANTE', carrera: 'Alimentos', permisos: ['FITO_CONSULTAR', 'FITO_REGISTRAR'] };
    expect(registrar.canActivate(contexto(u))).toBe(true);
  });

  it('un docente sin FITO_REGISTRAR en la lista no registra por ser docente', () => {
    const u = { id: 3, rol: 'DOCENTE', carrera: null, permisos: ['FITO_CONSULTAR'] };
    expect(() => registrar.canActivate(contexto(u))).toThrow(ForbiddenException);
  });

  it('la carrera sola no da el permiso si no viene en la lista', () => {
    const u = { id: 12, rol: 'ESTUDIANTE', carrera: 'Agropecuaria', permisos: [] };
    expect(() => registrar.canActivate(contexto(u))).toThrow(ForbiddenException);
  });

  it('consultar acepta cualquiera de los permisos de consulta', () => {
    const consultar = guardia(PERMISOS_CONSULTA);
    expect(consultar.canActivate(contexto({ id: 14, rol: 'ESTUDIANTE', permisos: ['FITO_CONSULTAR'] }))).toBe(true);
    expect(() => consultar.canActivate(contexto({ id: 5, rol: 'ESTUDIANTE', permisos: ['POSTCOSECHA_CONSULTAR'] }))).toThrow(ForbiddenException);
  });
});
