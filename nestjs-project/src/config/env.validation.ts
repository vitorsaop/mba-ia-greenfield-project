import * as Joi from 'joi';

const SQS_MAX_VISIBILITY_TIMEOUT_SECONDS = 43_200;

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  DB_HOST: Joi.string().default('localhost'),
  DB_PORT: Joi.number().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  JWT_SECRET: Joi.string().required(),
  JWT_REFRESH_SECRET: Joi.string().required(),
  JWT_ACCESS_EXPIRATION: Joi.string().default('15m'),
  JWT_REFRESH_EXPIRATION: Joi.string().default('7d'),
  CONFIRMATION_TOKEN_EXPIRATION_HOURS: Joi.number().default(1),
  PASSWORD_RESET_TOKEN_EXPIRATION_HOURS: Joi.number().default(1),
  APP_URL: Joi.string().uri().default('http://localhost:3000'),
  MAIL_HOST: Joi.string().default('mailpit'),
  MAIL_PORT: Joi.number().default(1025),
  MAIL_FROM: Joi.string().default('"StreamTube" <noreply@streamtube.com>'),
  SWAGGER_ENABLED: Joi.string().valid('true', 'false').default('false'),
  AWS_REGION: Joi.string().required(),
  AWS_ACCESS_KEY_ID: Joi.string(),
  AWS_SECRET_ACCESS_KEY: Joi.string(),
  S3_BUCKET: Joi.string().required(),
  S3_ENDPOINT: Joi.string().uri(),
  S3_PUBLIC_ENDPOINT: Joi.string().uri(),
  SQS_ENDPOINT: Joi.string().uri(),
  SQS_QUEUE_URL: Joi.string().uri().required(),
  SQS_DLQ_URL: Joi.string().uri().required(),
  SQS_VISIBILITY_TIMEOUT_SECONDS: Joi.number()
    .integer()
    .min(1)
    .max(SQS_MAX_VISIBILITY_TIMEOUT_SECONDS)
    .default(120),
  SQS_HEARTBEAT_INTERVAL_SECONDS: Joi.number().integer().min(1).default(30),
})
  // Fica na raiz porque a regra em uma chave não é aplicada ao valor padrão dela.
  .assert(
    '.SQS_HEARTBEAT_INTERVAL_SECONDS',
    Joi.number().less(Joi.ref('SQS_VISIBILITY_TIMEOUT_SECONDS')),
    'be less than SQS_VISIBILITY_TIMEOUT_SECONDS',
  );
