#!/usr/bin/env node
/**
 * Suite de aceptación del chatbot (≥200 casos + BD + carga). Escribe ACEPTACION_CHATBOT.md. Opción: --sin-bd.
 *
 */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
require('ts-node').register({ project: path.join(__dirname, '..', 'tsconfig.json'), transpileOnly: true });
const { main } = require('../src/chatbot/evaluacion/aceptacion');

main(process.argv.slice(2))
  .then(({ aprueba }) => {
    process.exitCode = aprueba ? 0 : 1;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 2;
  });
