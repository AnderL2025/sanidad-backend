#!/usr/bin/env node
/**
 * Ejecuta el banco de evaluación del chatbot (evaluacion/casos.json) y escribe EVALUACION_CHATBOT.md.
 * No usa ninguna base de datos ni servicio: datos de prueba en memoria y base de conocimientos real.
 *
 *   node scripts/evaluar-chatbot.js                       → con el modelo "mock"
 *   node scripts/evaluar-chatbot.js --nota="qué cambié"   → además registra la iteración en evaluacion/iteraciones.json
 *   LLM_PROVIDER=anthropic LLM_API_KEY=... node scripts/evaluar-chatbot.js --modelo-real
 *                                                         → con un modelo real (escribe EVALUACION_CHATBOT_MODELO_REAL.md)
 */
const path = require('path');
process.chdir(path.join(__dirname, '..'));
require('ts-node').register({ project: path.join(__dirname, '..', 'tsconfig.json'), transpileOnly: true });
const { main } = require('../src/chatbot/evaluacion/evaluar');

main(process.argv.slice(2))
  .then(({ pasan, total }) => process.exit(pasan === total ? 0 : 1))
  .catch((e) => {
    console.error(e);
    process.exit(2);
  });
