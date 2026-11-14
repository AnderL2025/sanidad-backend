#!/usr/bin/env node
/**
 * Ejecuta el banco de evaluación del chatbot (evaluacion/casos.json) y escribe EVALUACION_CHATBOT.md.
 * No usa ninguna base de datos ni servicio: datos de prueba en memoria y base de conocimientos real.
 *
 *   node scripts/evaluar-chatbot.js                       → con el modelo "mock"
 *   node scripts/evaluar-chatbot.js --nota="qué cambié"   → además registra la iteración en evaluacion/iteraciones.json
 *   node scripts/evaluar-chatbot.js --modelo-real [--reanudar] [--max-llamadas=N] [--casos=C01,CU02]
 *                                                         → con el modelo del .env (Groq: respeta 30/min, 8000 tokens/min y 1000/día;
 *                                                           guarda el avance para seguir otro día con --reanudar)
 *                                                         → con un modelo real (escribe EVALUACION_CHATBOT_MODELO_REAL.md)
 */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
require('ts-node').register({ project: path.join(__dirname, '..', 'tsconfig.json'), transpileOnly: true });
const { main } = require('../src/chatbot/evaluacion/evaluar');

main(process.argv.slice(2))
  .then(({ pasan, total }) => {
    // exitCode (y no process.exit) para no cortar conexiones abiertas: en Windows eso aborta Node al salir.
    process.exitCode = pasan === total ? 0 : 1;
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 2;
  });
