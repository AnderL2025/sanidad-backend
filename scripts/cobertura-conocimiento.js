#!/usr/bin/env node
/**
 * Matriz de cobertura de la base de conocimientos (fichas × 6 preguntas), con el redactor propio. Escribe COBERTURA_CONOCIMIENTO.md.
 *
 */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
require('ts-node').register({ project: path.join(__dirname, '..', 'tsconfig.json'), transpileOnly: true });
const { main } = require('../src/chatbot/evaluacion/cobertura');

main()
  .then(({ fallos }) => {
    process.exitCode = fallos ? 1 : 0;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 2;
  });
