import { envValidationSchema } from './env.validation';

const requiredEnv = {
  DB_USERNAME: 'user',
  DB_PASSWORD: 'pass',
  DB_NAME: 'db',
  JWT_SECRET: 'secret',
  JWT_REFRESH_SECRET: 'refresh-secret',
  AWS_REGION: 'us-east-1',
  S3_BUCKET: 'videos',
  SQS_QUEUE_URL: 'http://queue:9324/000000000000/videos',
  SQS_DLQ_URL: 'http://queue:9324/000000000000/videos-dlq',
};

const validate = (env: Record<string, string | undefined>) =>
  envValidationSchema.validate(
    { ...requiredEnv, ...env },
    { allowUnknown: true, abortEarly: false },
  );

describe('envValidationSchema — SWAGGER_ENABLED', () => {
  it('should reject SWAGGER_ENABLED with an invalid value', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'invalid' });
    expect(error).toBeDefined();
    expect(error!.message).toContain('SWAGGER_ENABLED');
  });

  it('should accept SWAGGER_ENABLED=true', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'true' });
    expect(error).toBeUndefined();
  });

  it('should accept SWAGGER_ENABLED=false', () => {
    const { error } = validate({ SWAGGER_ENABLED: 'false' });
    expect(error).toBeUndefined();
  });

  it('should apply default false when SWAGGER_ENABLED is not set', () => {
    const result = validate({});
    const value = result.value as { SWAGGER_ENABLED: string };
    expect(result.error).toBeUndefined();
    expect(value.SWAGGER_ENABLED).toBe('false');
  });
});

describe('envValidationSchema — storage and queue', () => {
  it.each(['AWS_REGION', 'S3_BUCKET', 'SQS_QUEUE_URL', 'SQS_DLQ_URL'])(
    'should reject a missing %s and name it in the error',
    (key) => {
      const { error } = validate({ [key]: undefined });
      expect(error?.message).toContain(`"${key}" is required`);
    },
  );

  it('should accept missing endpoints and credentials, as in production', () => {
    const result = validate({});
    const value = result.value as Record<string, unknown>;
    expect(result.error).toBeUndefined();
    expect(value).not.toHaveProperty('S3_ENDPOINT');
    expect(value).not.toHaveProperty('S3_PUBLIC_ENDPOINT');
    expect(value).not.toHaveProperty('SQS_ENDPOINT');
  });

  it('should apply the default visibility timeout and heartbeat', () => {
    const result = validate({});
    expect(result.value).toMatchObject({
      SQS_VISIBILITY_TIMEOUT_SECONDS: 120,
      SQS_HEARTBEAT_INTERVAL_SECONDS: 30,
    });
  });

  it('should accept a heartbeat shorter than the visibility timeout', () => {
    const { error } = validate({
      SQS_VISIBILITY_TIMEOUT_SECONDS: '60',
      SQS_HEARTBEAT_INTERVAL_SECONDS: '59',
    });
    expect(error).toBeUndefined();
  });

  it.each([
    ['equal', { visibility: '60', heartbeat: '60' }],
    ['longer', { visibility: '60', heartbeat: '61' }],
    ['longer by default', { visibility: '20', heartbeat: undefined }],
  ])(
    'should reject a heartbeat %s compared to the visibility timeout',
    (_case, { visibility, heartbeat }) => {
      const { error } = validate({
        SQS_VISIBILITY_TIMEOUT_SECONDS: visibility,
        SQS_HEARTBEAT_INTERVAL_SECONDS: heartbeat,
      });
      expect(error?.message).toContain(
        '"SQS_HEARTBEAT_INTERVAL_SECONDS" failed to be less than SQS_VISIBILITY_TIMEOUT_SECONDS',
      );
    },
  );
});
