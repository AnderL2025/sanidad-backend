#!/usr/bin/env node
/**
 * Prueba de carga del chatbot con modelo SIMULADO (no gasta el cupo real) y datos en memoria. Escribe CARGA_CHATBOT.md.
 *
 *   node scripts/prueba-carga-chatbot.js               → 10, 30 y 50 usuarios + 2 minutos con 50 usuarios
 *   node scripts/prueba-carga-chatbot.js --minutos=10  → memoria estable durante 10 minutos con 50 usuarios
 */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
require('ts-node').register({ project: path.join(__dirname, '..', 'tsconfig.json'), transpileOnly: true });
const { main } = require('../src/chatbot/evaluacion/prueba-carga');

main(process.argv.slice(2))
  .then(({ errores }) => {
    process.exitCode = errores ? 1 : 0;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 2;
  });
