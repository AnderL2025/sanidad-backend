/**
 * Simula SOLO para pruebas locales los dos servicios del ERP de los que depende Sanidad:
 *   - backend-login  (puerto 3101): GET /auth/me
 *   - ERP agronómico (puerto 3106): GET /agronomia/tareas/:id
 * Lee los usuarios y tareas reales de la BD indicada. El "token" de prueba es  u<id_usuario>  (ej. u12).
 * Uso:  DB_NAME=guanabana_prueba DB_PASSWORD=... node scripts/mock-servicios.js
 */
const http = require('http');
const { Client } = require('pg');

const db = new Client({
  host: process.env.DB_HOST || 'localhost', port: +(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
});

const usuarioDe = async (auth) => {
  const m = /^Bearer u(\d+)$/.exec(auth || '');
  if (!m) return null;
  const r = await db.query(
    `SELECT u.id, u.nombres, u.apellidos, r.nombre_rol AS rol, u.debe_cambiar_clave,
            ARRAY(SELECT DISTINCT p.codigo FROM permisos p WHERE p.id IN
              (SELECT permiso_id FROM rol_permisos WHERE rol_id = u.rol_id UNION SELECT permiso_id FROM usuario_permisos WHERE usuario_id = u.id)) AS permisos
       FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = $1 AND u.activo`, [m[1]]);
  return r.rows[0] || null;
};
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

http.createServer(async (req, res) => {
  try {
    if (req.headers.authorization === 'Bearer boom') return json(res, 500, { message: 'caído' });
    if (req.url === '/auth/me') {
      const u = await usuarioDe(req.headers.authorization);
      return u ? json(res, 200, u) : json(res, 401, { message: 'Token inválido' });
    }
    json(res, 404, {});
  } catch (e) { json(res, 500, { message: e.message }); }
}).listen(3101);

http.createServer(async (req, res) => {
  try {
    const u = await usuarioDe(req.headers.authorization);
    if (!u) return json(res, 401, {});
    const m = /^\/agronomia\/tareas\/(\d+)$/.exec(req.url);
    if (!m) return json(res, 404, {});
    const r = await db.query(
      `SELECT t.id, t.estado, t.lote_id, t.planta_id, t.usuario_id, tt.nombre_tarea AS tipo, tt.app_registro
         FROM tareas t JOIN tipos_tarea tt ON tt.id = t.tipo_tarea_id WHERE t.id = $1`, [m[1]]);
    if (!r.rows.length) return json(res, 404, {});
    const t = r.rows[0];
    if (t.usuario_id !== u.id && !['DOCENTE', 'ADMINISTRADOR'].includes(u.rol)) return json(res, 403, {});
    json(res, 200, t);
  } catch (e) { json(res, 500, { message: e.message }); }
}).listen(3106);

db.connect().then(() => console.log('mock login :3101 · mock ERP :3106'));
