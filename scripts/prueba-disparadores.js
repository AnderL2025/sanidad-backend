/* eslint-disable */
// Fase 1 (ronda ERP real, 27/11/2026): fuerza DE VERDAD cada rechazo de la base sobre fito_afectaciones
// (disparador fito_afectaciones_validar, CHECK, FK, NOT NULL, únicos) y pasa el error real de PostgreSQL por el
// traductor del backend (dist/common/filters/http-exception.filter.js). Ninguno puede terminar en 500 (INC-09).
// Todo va dentro de BEGIN … ROLLBACK con un SAVEPOINT por caso: no queda nada escrito.
// Uso: DB_PASSWORD=… node scripts/prueba-disparadores.js [<base copia>]   (requiere `yarn build` antes)
const path = require('path');
const { Client } = require('pg');
const { QueryFailedError } = require('typeorm');
const { traducirErrorBd } = require(path.join(__dirname, '..', 'dist', 'common', 'filters', 'http-exception.filter.js'));

const base = `INSERT INTO fito_afectaciones (tipo_evento, afectacion_id, planta_id, lote_id, catalogo_id, severidad, tarea_id,
  insumo_id, dosis, dosis_unidad, resultado, registrado_por, estado, uuid) VALUES `;
// Valores válidos de partida: una DETECCION de la planta 9 del lote 1 (ficha 1 = enfermedad), del usuario 12.
const det = (o = {}) => {
  const v = { tipo: `'DETECCION'`, af: 'NULL', planta: 9, lote: 1, cat: 1, sev: `'LEVE'`, tarea: 'NULL', insumo: 'NULL',
    dosis: 'NULL', unidad: 'NULL', res: 'NULL', por: 12, estado: `'REGISTRADO'`, uuid: 'gen_random_uuid()', ...o };
  return `${base}(${v.tipo}, ${v.af}, ${v.planta}, ${v.lote}, ${v.cat}, ${v.sev}, ${v.tarea}, ${v.insumo}, ${v.dosis}, ${v.unidad}, ${v.res}, ${v.por}, ${v.estado}, ${v.uuid})`;
};
const seg = (o = {}) => det({ tipo: `'SEGUIMIENTO'`, af: 4, planta: 16, cat: 'NULL', sev: 'NULL', res: `'MEJORO'`, ...o });

const casos = [
  ['disparador chk_fito_sigue_deteccion (tratamiento de un tratamiento)', [det({ tipo: `'TRATAMIENTO'`, af: 2, cat: 3, sev: 'NULL' })]],
  ['disparador chk_fito_misma_planta (seguimiento de otra planta)', [seg({ planta: 9 })]],
  ['disparador chk_fito_deteccion_anulada', [`UPDATE fito_afectaciones SET estado = 'ANULADO' WHERE id = 4`, seg()]],
  ['disparador chk_fito_tipo_catalogo (detección con ficha de tratamiento)', [det({ cat: 3 })]],
  ['disparador chk_fito_tarea_del_lote (labor de otro lote)', [det({ tarea: 23 })]],
  ['CHECK chk_fito_evento (detección sin severidad)', [det({ sev: 'NULL' })]],
  ['CHECK chk_fito_evento (seguimiento sin resultado)', [seg({ res: 'NULL' })]],
  ['CHECK chk_fito_dosis (dosis sin insumo)', [det({ tipo: `'TRATAMIENTO'`, af: 4, planta: 16, cat: 3, sev: 'NULL', dosis: 2 })]],
  ['CHECK dosis > 0', [det({ tipo: `'TRATAMIENTO'`, af: 4, planta: 16, cat: 3, sev: 'NULL', insumo: 1, dosis: -1 })]],
  ['CHECK severidad', [det({ sev: `'GRAVISIMA'` })]],
  ['CHECK resultado', [seg({ res: `'CURADA'` })]],
  ['CHECK estado', [det({ estado: `'BORRADO'` })]],
  ['CHECK tipo_evento', [det({ tipo: `'OTRO'` })]],
  ['FK fk_fito_planta_del_lote (planta de otro lote)', [det({ lote: 2 })]],
  ['FK registrado_por inexistente', [det({ por: 999999 })]],
  ['FK catalogo_id inexistente', [det({ cat: 999999 })]],
  ['FK insumo_id inexistente', [det({ tipo: `'TRATAMIENTO'`, af: 4, planta: 16, cat: 3, sev: 'NULL', insumo: 999999 })]],
  ['FK tarea_id inexistente', [det({ tarea: 999999 })]],
  ['FK afectacion_id inexistente (también el disparador)', [seg({ af: 999999 })]],
  ['NOT NULL planta_id', [det({ planta: 'NULL' })]],
  ['único uuid repetido', [det({ uuid: '(SELECT uuid FROM fito_afectaciones WHERE id = 1)' })]],
  ['formato: uuid mal escrito', [det({ uuid: `'no-es-uuid'` })]],
];

if (process.argv[2]) process.env.DB_NAME = process.argv[2]; // la base también puede ir como argumento
(async () => {
  const c = new Client({ host: process.env.DB_HOST || 'localhost', port: +(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'postgres', password: process.env.DB_PASSWORD, database: process.env.DB_NAME || 'sanidad_prueba_tmp' });
  await c.connect();
  let ok = 0, mal = 0;
  console.log(`# Rechazos de la base sobre fito_afectaciones (${process.env.DB_NAME || 'sanidad_prueba_tmp'})\n`);
  console.log('| Caso | Código PG | Restricción | HTTP | Mensaje |\n|---|---|---|---|---|');
  await c.query('BEGIN');
  for (const [nombre, sqls] of casos) {
    await c.query('SAVEPOINT caso');
    let err = null;
    try { for (const s of sqls) await c.query(s); } catch (e) { err = e; }
    await c.query('ROLLBACK TO SAVEPOINT caso');
    if (!err) { mal++; console.log(`| ✘ ${nombre} | — | — | — | la base NO rechazó |`); continue; }
    const t = traducirErrorBd(new QueryFailedError(sqls.at(-1), [], err));
    const bien = t && t.status >= 400 && t.status < 500 && !/fito_|INSERT|constraint|relation/i.test(t.message);
    bien ? ok++ : mal++;
    console.log(`| ${bien ? '' : '✘ '}${nombre} | ${err.code} | ${err.constraint || ''} | ${t ? t.status : 500} | ${t ? t.message : 'Error interno del servidor'} |`);
  }
  await c.query('ROLLBACK');
  await c.end();
  console.log(`\nResultado: ${ok} correctas, ${mal} fallidas`);
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
