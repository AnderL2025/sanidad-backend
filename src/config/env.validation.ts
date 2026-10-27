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
});