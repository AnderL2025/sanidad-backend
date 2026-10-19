import { BadRequestException, Injectable, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';

const CLAVE = 'reinspeccion_dias';
const POR_DEFECTO = 7;

/** Parámetros del módulo de sanidad que define el docente/administrador (tabla fito_configuracion). */
@Injectable()
export class ConfiguracionService implements OnModuleInit {
  constructor(private readonly ds: DataSource) {}

  async onModuleInit() {
    await this.ds.query(`CREATE TABLE IF NOT EXISTS fito_configuracion (
      clave VARCHAR(60) PRIMARY KEY,
      valor VARCHAR(200) NOT NULL,
      usuario_id INTEGER REFERENCES usuarios(id),
      actualizado_en TIMESTAMP NOT NULL DEFAULT now()
    )`);
  }

  async reinspeccion() {
    const f = await this.ds.query(
      `SELECT c.valor, c.actualizado_en AS "actualizadoEn", u.nombres || ' ' || u.apellidos AS "actualizadoPor"
       FROM fito_configuracion c LEFT JOIN usuarios u ON u.id = c.usuario_id WHERE c.clave = $1`,
      [CLAVE],
    );
    if (!f.length) return { dias: POR_DEFECTO, definido: false, actualizadoEn: null, actualizadoPor: null };
    return { dias: parseInt(f[0].valor, 10), definido: true, actualizadoEn: f[0].actualizadoEn, actualizadoPor: f[0].actualizadoPor };
  }

  async definirReinspeccion(dias: number, usuarioId: number) {
    if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw new BadRequestException('Los días de reinspección deben ser un número entero entre 1 y 365.');
    const antes = (await this.reinspeccion()).dias;
    await this.ds.transaction(async (m) => {
      await m.query(
        `INSERT INTO fito_configuracion (clave, valor, usuario_id, actualizado_en) VALUES ($1, $2, $3, now())
         ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, usuario_id = EXCLUDED.usuario_id, actualizado_en = now()`,
        [CLAVE, String(dias), usuarioId],
      );
      await m.query(
        `INSERT INTO auditoria (usuario_id, tabla_afectada, accion, registro_id, descripcion) VALUES ($1, 'fito_configuracion', 'UPDATE', 0, $2)`,
        [usuarioId, `Reinspección sugerida: ${antes} → ${dias} días`],
      );
    });
    return { mensaje: 'Días de reinspección actualizados', ...(await this.reinspeccion()) };
  }
}
