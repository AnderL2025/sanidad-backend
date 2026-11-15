#!/usr/bin/env node
/**
 * Verifica las respuestas de Anona contra la base de datos real (solo lectura) y escribe VERIFICACION_BD.md.
 * Lee la conexión del .env sin imprimir nada; la sesión es de solo lectura (default_transaction_read_only = on).
 *
 *   node scripts/verificar-chatbot-contra-bd.js                      → todos los casos con el redactor del sistema (no gasta cupo)
 *   node scripts/verificar-chatbot-contra-bd.js --casos=S01,A01      → solo esos casos
 *   node scripts/verificar-chatbot-contra-bd.js --modelo-real        → además, una muestra con el modelo del .env (máximo 12 llamadas)
 *                                     [--max-llamadas=N] [--muestra=S01,K02,…] [--usuario=12]
 *
 * Repetirlo cada vez que lleguen datos nuevos de sensores o se registren afectaciones: los valores esperados salen de la
 * BD en el momento, no están fijos en el script.
 */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
require('ts-node').register({ project: path.join(__dirname, '..', 'tsconfig.json'), transpileOnly: true });
const { main } = require('../src/chatbot/evaluacion/verificar-bd');

main(process.argv.slice(2))
  .then(({ pasan, total, real }) => {
    process.exitCode = pasan === total && real.every((x) => x.ok) ? 0 : 1;
  })
  .catch((e) => {
    console.error(e.message || e);
    process.exitCode = 2;
  });
