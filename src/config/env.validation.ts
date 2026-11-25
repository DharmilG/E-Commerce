import Joi from 'joi';

/** DATABASE_URL is the only hard requirement in the scaffold. */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(4070),
  DATABASE_URL: Joi.string()
    .uri({ scheme: ['postgres', 'postgresql'] })
    .required()
    .messages({
      'any.required': 'DATABASE_URL is required',
      'string.uri': 'DATABASE_URL must be a postgres:// or postgresql:// URI',
    }),
  JWT_SECRET: Joi.string().min(32).required().messages({
    'any.required': 'JWT_SECRET is required to verify admin tokens',
  }),
  KAFKA_BROKERS: Joi.string().default('localhost:9092'),
  SQS_ENDPOINT: Joi.string().uri().allow('').default('http://localhost:4566'),
  DISABLE_OUTBOX_RELAY: Joi.string().valid('true', 'false').optional(),
});
