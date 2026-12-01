import { validateEnv } from './env.validation.js';

const validEnv = {
  DATABASE_URL: 'postgresql://atlas:atlas@localhost:5432/atlasnos',
  RABBITMQ_URL: 'amqp://atlas:atlas@localhost:5672',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY: 'atlasminio',
  S3_SECRET_KEY: 'atlasminio123',
  S3_BUCKET: 'atlas-media',
  S3_PUBLIC_URL: 'http://localhost:9000/atlas-media',
};

describe('validateEnv', () => {
  it('aplica valores padrão e converte tipos', () => {
    const env = validateEnv({ ...validEnv, CORS_ORIGINS: 'http://a.com, http://b.com' });
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.JWT_EXPIRES_IN).toBe('7d');
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(16);
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
    expect(env.CORS_ORIGINS).toEqual(['http://a.com', 'http://b.com']);
  });

  it('exige JWT_SECRET forte em produção', () => {
    expect(() => validateEnv({ ...validEnv, NODE_ENV: 'production' })).toThrow(/JWT_SECRET é obrigatória/);
  });

  it('falha com mensagem clara quando faltam variáveis', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL é obrigatória/);
  });

  it('rejeita URLs com protocolo incorreto', () => {
    expect(() => validateEnv({ ...validEnv, RABBITMQ_URL: 'http://localhost' })).toThrow(/RABBITMQ_URL/);
  });

  it('rejeita wildcard "*" ou protocolo inválido em CORS_ORIGINS', () => {
    expect(() => validateEnv({ ...validEnv, CORS_ORIGINS: '*' })).toThrow(/wildcard "\*"/);
    expect(() => validateEnv({ ...validEnv, CORS_ORIGINS: 'ftp://invalido.local' })).toThrow(
      /CORS_ORIGINS contém origem com protocolo inválido/,
    );
  });

  it('rejeita credenciais padrão locais quando NODE_ENV=production', () => {
    expect(() =>
      validateEnv({
        ...validEnv,
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-production-jwt-secret-with-at-least-32-chars',
      }),
    ).toThrow(/padrão de desenvolvimento não pode ser usada em produção/);
  });

  it('permite S3_PUBLIC_URL opcional (null quando ausente), normaliza CORS_ORIGINS e aceita fallback MINIO_*', () => {
    const env = validateEnv({
      DATABASE_URL: 'postgresql://produser:prodpass@ep-neon.aws.neon.tech:5432/atlas?sslmode=require',
      RABBITMQ_URL: 'amqps://user:pass@woodpecker.rmq.cloudamqp.com/vhost',
      MINIO_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
      MINIO_ROOT_USER: 'r2-access-key',
      MINIO_ROOT_PASSWORD: 'r2-secret-key-production',
      MINIO_BUCKET: 'atlas-prod',
      S3_FORCE_PATH_STYLE: 'false',
      CORS_ORIGINS: 'http://localhost:5173, https://atlas-nos.vercel.app/',
    });

    expect(env.S3_PUBLIC_URL).toBeNull();
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
    expect(env.S3_ENDPOINT).toBe('https://account.r2.cloudflarestorage.com');
    expect(env.S3_BUCKET).toBe('atlas-prod');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://atlas-nos.vercel.app']);
  });
});
