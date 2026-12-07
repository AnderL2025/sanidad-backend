import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  PORT: Joi.number().default(3010),
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().required(),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  // Conexiones del pool y tiempo máximo de una consulta (ms).
  DB_POOL_MAX: Joi.number().integer().min(1).max(100).default(10),
  DB_STATEMENT_TIMEOUT_MS: Joi.number().integer().min(1000).max(600000).default(15000),
  // DEPLOY-01: SSL para la base en la nube. DB_SSL_CA = ruta al certificado de la autoridad (cifra y verifica).
  // DB_SSL_VERIFICAR=false cifra sin comprobar la identidad del servidor: solo como apaño para empezar.
  DB_SSL: Joi.boolean().default(false),
  DB_SSL_CA: Joi.string().allow('').optional(),
  DB_SSL_VERIFICAR: Joi.boolean().default(true),
  // backend-login (valida la sesión con GET {AUTH_URL}/auth/me)
  AUTH_URL: Joi.string().uri().required(),
  // ERP agronómico, incluye el prefijo: http://<IP>:3006/agronomia
  ERP_URL: Joi.string().uri().required(),
  // ── Chatbot (todas opcionales; sin clave de API funciona con el modelo "mock") ──
  LLM_PROVIDER: Joi.string().valid('mock', 'anthropic', 'openai-compatible', 'ollama', 'groq', 'cerebras').default('mock'),
  LLM_API_KEY: Joi.string().allow('').optional(),
  LLM_MODEL: Joi.string().allow('').optional(),
  LLM_BASE_URL: Joi.string().uri().allow('').optional(),
  // 12 s, igual que chatbot.config.ts y docs/CHATBOT_CONTRATO_API.md (antes 60 s aquí ganaba y la app ya se había rendido a los 20 s).
  LLM_TIMEOUT_MS: Joi.number().integer().min(1000).max(180000).default(12000),
  LLM_REINTENTOS: Joi.number().integer().min(0).max(5).default(2),
  // Sin valor por defecto aquí: depende del proveedor (src/chatbot/chatbot.config.ts › PERFILES).
  LLM_MAX_TOKENS_RESPUESTA: Joi.number().integer().min(300).max(16000).allow('').optional(),
  CHATBOT_PRESUPUESTO_TOKENS: Joi.number().integer().min(2000).max(200000).allow('').optional(),
  // Límites del plan del proveedor (0 = sin límite). Por defecto, los del perfil (Groq: 30/min, 8000 tokens/min, 1000/día).
  LLM_PETICIONES_POR_MINUTO: Joi.number().integer().min(0).max(10000).allow('').optional(),
  LLM_TOKENS_POR_MINUTO: Joi.number().integer().min(0).max(10000000).allow('').optional(),
  LLM_PETICIONES_POR_DIA: Joi.number().integer().min(0).max(10000000).allow('').optional(),
  LLM_ESPERA_MAXIMA_MS: Joi.number().integer().min(0).max(600000).allow('').optional(),
  LLM_RAZONAMIENTO: Joi.string().valid('low', 'medium', 'high').allow('').optional(),
  // Modelos de respaldo del mismo proveedor, separados por coma (vacío = los del perfil; "ninguno" = sin respaldo).
  LLM_MODELOS_RESPALDO: Joi.string().allow('').optional(),
  // Segunda clave opcional (Cerebras), último respaldo. Nunca subirla.
  CEREBRAS_API_KEY: Joi.string().allow('').optional(),
  // Caché de respuestas del modelo: máximo de entradas (0 = sin caché) y minutos de vigencia.
  CHATBOT_CACHE_MAXIMO: Joi.number().integer().min(0).max(100000).allow('').optional(),
  CHATBOT_CACHE_MINUTOS: Joi.number().integer().min(1).max(100000).allow('').optional(),
  CHATBOT_DIR_CONOCIMIENTO: Joi.string().allow('').optional(),
  CHATBOT_DIR_REGLAS: Joi.string().allow('').optional(),
  CHATBOT_LIMITE_POR_MINUTO: Joi.number().integer().min(1).max(600).default(20),
  CHATBOT_HISTORIAL_MAX_TURNOS: Joi.number().integer().min(0).max(40).default(8),
  // Orígenes permitidos para la web, separados por coma. Vacío = como hasta ahora (cualquier origen).
  CORS_ORIGENES: Joi.string().allow('').optional(),
  // Registros por la salida estándar: error | warn | log | debug.
  LOG_LEVEL: Joi.string().valid('error', 'warn', 'log', 'debug', 'verbose').default('log'),
  // TEMPORAL: lotes y plantas desde Sanidad mientras no haya ERP (src/modo-prueba). false = esas rutas responden 404.
  MODO_PRUEBA_LOTES: Joi.string().valid('true', 'false').default('true'),
  // Carpeta de las imágenes oficiales del catálogo (por defecto ./uploads/catalogo). Hay que respaldarla.
  CATALOGO_UPLOADS_DIR: Joi.string().allow('').optional(),
  // Escrituras por usuario por minuto (0 = sin límite).
  LIMITE_ESCRITURAS_POR_MINUTO: Joi.number().integer().min(0).max(100000).allow('').optional(),
});