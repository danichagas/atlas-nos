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
});
