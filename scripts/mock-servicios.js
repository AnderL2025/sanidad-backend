/**
 * Simula SOLO para pruebas locales backend-login (puerto 3101): GET /auth/me.
 * Lee los usuarios reales de la BD indicada; los permisos salen de v_permisos_efectivos (rol, carrera y delegados),
 * igual que el login real (backend-login › permisos.service.ts). El "token" de prueba es  u<id_usuario>  (ej. u12).
 * El ERP lo simula scripts/erp-simulado.js.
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
            ARRAY(SELECT DISTINCT v.codigo FROM v_permisos_efectivos v WHERE v.usuario_id = u.id) AS permisos
       FROM usuarios u JOIN roles r ON r.id = u.rol_id WHERE u.id = $1 AND u.activo`, [m[1]]);
  return r.rows[0] || null;
};
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

http.createServer(async (req, res) => {
  try {
    if (req.headers.authorization === 'Bearer boom') return json(res, 500, { message: 'caído' });
    // Usuario de otro módulo, autenticado pero sin ningún permiso de Sanidad (matriz de autorización).
    if (req.headers.authorization === 'Bearer nada') return json(res, 200, { id: 5, nombres: 'Sin', apellidos: 'Permisos', rol: 'ESTUDIANTE', permisos: ['POSTCOSECHA_CONSULTAR'], debe_cambiar_clave: false });
    if (req.url === '/auth/me') {
      const u = await usuarioDe(req.headers.authorization);
      return u ? json(res, 200, u) : json(res, 401, { message: 'Token inválido' });
    }
    json(res, 404, {});
  } catch (e) { json(res, 500, { message: e.message }); }
}).listen(3101);

db.connect().then(() => console.log('mock login :3101'));
