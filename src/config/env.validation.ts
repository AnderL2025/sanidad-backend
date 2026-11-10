import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().default(3007),
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().required(),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  // backend-login (valida la sesión con GET {AUTH_URL}/auth/me)
  AUTH_URL: Joi.string().uri().required(),
  // ERP agronómico, incluye el prefijo: http://<IP>:3006/agronomia
  ERP_URL: Joi.string().uri().required(),
  // ── Chatbot (todas opcionales; sin clave de API funciona con el modelo "mock") ──
  LLM_PROVIDER: Joi.string().valid('mock', 'anthropic', 'openai-compatible', 'ollama').default('mock'),
  LLM_API_KEY: Joi.string().allow('').optional(),
  LLM_MODEL: Joi.string().allow('').optional(),
  LLM_BASE_URL: Joi.string().uri().allow('').optional(),
  LLM_TIMEOUT_MS: Joi.number().integer().min(1000).max(180000).default(60000),
  LLM_REINTENTOS: Joi.number().integer().min(0).max(5).default(2),
  LLM_MAX_TOKENS_RESPUESTA: Joi.number().integer().min(500).max(16000).default(8000),
  CHATBOT_PRESUPUESTO_TOKENS: Joi.number().integer().min(4000).max(200000).default(30000),
  CHATBOT_DIR_CONOCIMIENTO: Joi.string().allow('').optional(),
  CHATBOT_DIR_REGLAS: Joi.string().allow('').optional(),
  CHATBOT_LIMITE_POR_MINUTO: Joi.number().integer().min(1).max(600).default(20),
  CHATBOT_HISTORIAL_MAX_TURNOS: Joi.number().integer().min(0).max(40).default(8),
  // Orígenes permitidos para la web, separados por coma. Vacío = como hasta ahora (cualquier origen).
  CORS_ORIGENES: Joi.string().allow('').optional(),
});