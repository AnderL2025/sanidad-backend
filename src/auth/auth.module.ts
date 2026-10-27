import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SesionGuard } from './guards/sesion.guard';
import { RolesGuard } from './guards/roles.guard';
import { PermisosGuard } from './guards/permisos.guard';

@Module({
  imports: [ConfigModule],
  providers: [SesionGuard, RolesGuard, PermisosGuard],
  exports: [SesionGuard, RolesGuard, PermisosGuard],
})
export class AuthModule {}
