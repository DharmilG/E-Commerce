import Joi from 'joi';

/**
 * Every variable is defaulted or required so a bad deploy fails at boot with a
 * named reason instead of silently collecting nothing. DATABASE_URL is the only
 * hard requirement in the scaffold: without it notify cannot audit a send.
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(4080),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required()
    .messages({
      'any.required': 'DATABASE_URL is required',
      'string.uri': 'DATABASE_URL must be a postgres:// or postgresql:// URI',
    }),
  KAFKA_BROKERS: Joi.string().default('localhost:9092'),
  SQS_ENDPOINT: Joi.string().uri().allow('').default('http://localhost:4566'),
  NOTIFY_INTERNAL_SERVICE_KEY: Joi.string().min(16).optional(),
});
