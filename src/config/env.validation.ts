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
  // The worker lands in ntf-003; the consumer only needs the URL later.
  AUTH_SVC_URL: Joi.string().uri().default('http://localhost:4010'),
  KAFKA_CONSUMER_ENABLED: Joi.string().valid('true', 'false').default('true'),
  // ntf-002 is producer-only: no poller until the send-email worker exists.
  SQS_TASKS_ENABLED: Joi.string().valid('true', 'false').default('false'),
  SMTP_HOST: Joi.string().default('localhost'),
  SMTP_PORT: Joi.number().port().default(1025),
  SMTP_FROM: Joi.string().email().default('no-reply@example.com'),
});
