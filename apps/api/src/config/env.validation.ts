/**
 * Validação e tipagem das variáveis de ambiente da API.
 *
 * Executada uma única vez na inicialização pelo ConfigModule: se algo estiver
 * ausente ou inválido, a API falha imediatamente com uma mensagem clara.
 * As variáveis estão documentadas em `apps/api/.env.example`.
 */

const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

const DEV_JWT_FALLBACK = 'dev-placeholder-jwt-secret-min-32-chars';
const DURATION_PATTERN = /^\d+(s|m|h|d)?$/;

export interface EnvironmentVariables {
  NODE_ENV: NodeEnv;
  PORT: number;
  API_PREFIX: string;
  CORS_ORIGINS: string[];

  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;

  DATABASE_URL: string;
  RABBITMQ_URL: string;

  S3_ENDPOINT: string;
  S3_REGION: string;
  S3_ACCESS_KEY: string;
  S3_SECRET_KEY: string;
  S3_BUCKET: string;
  S3_FORCE_PATH_STYLE: boolean;
  S3_PUBLIC_PREFIX: string;
  S3_PUBLIC_URL: string | null;
}

type RawEnv = Record<string, unknown>;

class EnvReader {
  readonly errors: string[] = [];

  constructor(private readonly raw: RawEnv) {}

  private read(key: string, fallback?: string, aliasKeys: string[] = []): string | undefined {
    const value = this.raw[key];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();

    for (const alias of aliasKeys) {
      const aliasVal = this.raw[alias];
      if (typeof aliasVal === 'string' && aliasVal.trim() !== '') return aliasVal.trim();
    }

    if (fallback !== undefined) return fallback;
    this.errors.push(`${key} é obrigatória`);
    return undefined;
  }

  string(key: string, fallback?: string, aliasKeys: string[] = []): string {
    return this.read(key, fallback, aliasKeys) ?? '';
  }

  url(key: string, protocols: string[], fallback?: string, aliasKeys: string[] = []): string {
    const value = this.read(key, fallback, aliasKeys);
    if (value === undefined) return '';
    try {
      const { protocol } = new URL(value);
      if (!protocols.includes(protocol)) {
        this.errors.push(`${key} deve usar o protocolo ${protocols.join(' ou ')} (recebido: ${protocol})`);
      }
    } catch {
      this.errors.push(`${key} não é uma URL válida`);
    }
    return value;
  }

  optionalUrl(key: string, protocols: string[]): string | null {
    const rawValue = this.raw[key];
    if (typeof rawValue !== 'string' || rawValue.trim() === '') {
      return null;
    }
    const value = rawValue.trim();
    try {
      const { protocol } = new URL(value);
      if (!protocols.includes(protocol)) {
        this.errors.push(`${key} deve usar o protocolo ${protocols.join(' ou ')} (recebido: ${protocol})`);
      }
    } catch {
      this.errors.push(`${key} não é uma URL válida`);
    }
    return value.replace(/\/+$/, '');
  }

  port(key: string, fallback?: string): number {
    const value = this.read(key, fallback);
    const port = Number(value);
    if (value !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      this.errors.push(`${key} deve ser uma porta entre 1 e 65535`);
    }
    return port;
  }

  boolean(key: string, fallback?: string): boolean {
    const value = this.read(key, fallback)?.toLowerCase();
    if (value !== undefined && value !== 'true' && value !== 'false') {
      this.errors.push(`${key} deve ser "true" ou "false"`);
    }
    return value === 'true';
  }

  oneOf<T extends string>(key: string, options: readonly T[], fallback?: T): T {
    const value = this.read(key, fallback);
    if (value !== undefined && !options.includes(value as T)) {
      this.errors.push(`${key} deve ser um de: ${options.join(', ')}`);
    }
    return value as T;
  }

  list(key: string, fallback?: string): string[] {
    return (this.read(key, fallback) ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  corsOrigins(key: string, fallback?: string): string[] {
    const items = this.list(key, fallback);
    if (items.length === 0) {
      this.errors.push(`${key} deve informar ao menos uma origem permitida`);
      return items;
    }

    const normalized: string[] = [];
    for (const origin of items) {
      if (origin === '*') {
        this.errors.push(`${key} não permite wildcard "*" quando credentials está habilitado`);
        continue;
      }
      try {
        const parsed = new URL(origin);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          this.errors.push(`${key} contém origem com protocolo inválido (${origin})`);
          continue;
        }
        normalized.push(parsed.origin);
      } catch {
        this.errors.push(`${key} contém origem inválida (${origin})`);
      }
    }

    return normalized;
  }

  jwtSecret(nodeEnv: NodeEnv): string {
    const fallback = nodeEnv === 'production' ? undefined : DEV_JWT_FALLBACK;
    const secret = this.read('JWT_SECRET', fallback);
    if (secret === undefined) return '';
    const minLength = nodeEnv === 'production' ? 32 : 16;
    if (secret.length < minLength) {
      this.errors.push(`JWT_SECRET deve ter pelo menos ${minLength} caracteres`);
    }
    if (nodeEnv === 'production' && secret === DEV_JWT_FALLBACK) {
      this.errors.push('JWT_SECRET de desenvolvimento não pode ser usado em produção');
    }
    return secret;
  }

  duration(key: string, fallback: string): string {
    const value = this.read(key, fallback) ?? fallback;
    if (!DURATION_PATTERN.test(value)) {
      this.errors.push(`${key} deve seguir o formato de duração (ex.: 15m, 1h, 7d ou segundos)`);
    }
    return value;
  }
}

export function validateEnv(raw: RawEnv): EnvironmentVariables {
  const env = new EnvReader(raw);
  const nodeEnv = env.oneOf('NODE_ENV', NODE_ENVS, 'development');

  const config: EnvironmentVariables = {
    NODE_ENV: nodeEnv,
    PORT: env.port('PORT', '3000'),
    API_PREFIX: env.string('API_PREFIX', 'api'),
    CORS_ORIGINS: env.corsOrigins('CORS_ORIGINS', 'http://localhost:5173'),

    JWT_SECRET: env.jwtSecret(nodeEnv),
    JWT_EXPIRES_IN: env.duration('JWT_EXPIRES_IN', '7d'),

    DATABASE_URL: env.url('DATABASE_URL', ['postgres:', 'postgresql:']),
    RABBITMQ_URL: env.url('RABBITMQ_URL', ['amqp:', 'amqps:']),

    S3_ENDPOINT: env.url('S3_ENDPOINT', ['http:', 'https:'], undefined, ['MINIO_ENDPOINT']),
    S3_REGION: env.string('S3_REGION', 'us-east-1'),
    S3_ACCESS_KEY: env.string('S3_ACCESS_KEY', undefined, ['MINIO_ROOT_USER']),
    S3_SECRET_KEY: env.string('S3_SECRET_KEY', undefined, ['MINIO_ROOT_PASSWORD']),
    S3_BUCKET: env.string('S3_BUCKET', undefined, ['MINIO_BUCKET']),
    S3_FORCE_PATH_STYLE: env.boolean('S3_FORCE_PATH_STYLE', 'true'),
    S3_PUBLIC_PREFIX: env.string('S3_PUBLIC_PREFIX', 'thumbnails', ['MINIO_PUBLIC_PREFIX']),
    S3_PUBLIC_URL: env.optionalUrl('S3_PUBLIC_URL', ['http:', 'https:']),
  };

  if (nodeEnv === 'production') {
    if (config.S3_SECRET_KEY === 'atlasminio123') {
      env.errors.push('S3_SECRET_KEY padrão de desenvolvimento não pode ser usada em produção');
    }
    if (config.DATABASE_URL.includes('//atlas:atlas@')) {
      env.errors.push('DATABASE_URL com credenciais padrão de desenvolvimento não pode ser usada em produção');
    }
    if (config.RABBITMQ_URL.includes('//atlas:atlas@')) {
      env.errors.push('RABBITMQ_URL com credenciais padrão de desenvolvimento não pode ser usada em produção');
    }
  }

  if (env.errors.length > 0) {
    throw new Error(
      [
        'Variáveis de ambiente inválidas:',
        ...env.errors.map((error) => `  - ${error}`),
        'Dica: copie apps/api/.env.example para apps/api/.env (ou rode `npm run env:setup` na raiz).',
      ].join('\n'),
    );
  }

  return config;
}
