#!/usr/bin/env node
/**
 * Pruebas adversariales del chatbot (Fase D de la compuerta): corre evaluacion/adversarial.json (casos escritos por un
 * subagente que no vio el código) con el redactor propio, sin cupo del modelo. Escribe ADVERSARIAL_ULTIMA_CORRIDA.md.
 * Opciones: --salida ARCHIVO.md, --banco RUTA.json. Sale con código 1 si queda algún fallo grave.
 */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
require('ts-node').register({ project: path.join(__dirname, '..', 'tsconfig.json'), transpileOnly: true });
const { main } = require('../src/chatbot/evaluacion/adversarial');

main(process.argv.slice(2))
  .then(({ graves }) => {
    process.exitCode = graves ? 1 : 0;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 2;
  });
