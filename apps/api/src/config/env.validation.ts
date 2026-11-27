/**
 * Validação e tipagem das variáveis de ambiente da API.
 *
 * Executada uma única vez na inicialização pelo ConfigModule: se algo estiver
 * ausente ou inválido, a API falha imediatamente com uma mensagem clara.
 * As variáveis estão documentadas em `apps/api/.env.example`.
 */

const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

export interface EnvironmentVariables {
  NODE_ENV: NodeEnv;
  PORT: number;
  API_PREFIX: string;
  CORS_ORIGINS: string[];

  DATABASE_URL: string;
  RABBITMQ_URL: string;

  S3_ENDPOINT: string;
  S3_REGION: string;
  S3_ACCESS_KEY: string;
  S3_SECRET_KEY: string;
  S3_BUCKET: string;
  S3_FORCE_PATH_STYLE: boolean;
  S3_PUBLIC_PREFIX: string;
  S3_PUBLIC_URL: string;
}

type RawEnv = Record<string, unknown>;

class EnvReader {
  readonly errors: string[] = [];

  constructor(private readonly raw: RawEnv) {}

  private read(key: string, fallback?: string): string | undefined {
    const value = this.raw[key];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
    if (fallback !== undefined) return fallback;
    this.errors.push(`${key} é obrigatória`);
    return undefined;
  }

  string(key: string, fallback?: string): string {
    return this.read(key, fallback) ?? '';
  }

  url(key: string, protocols: string[], fallback?: string): string {
    const value = this.read(key, fallback);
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
}

export function validateEnv(raw: RawEnv): EnvironmentVariables {
  const env = new EnvReader(raw);

  const config: EnvironmentVariables = {
    NODE_ENV: env.oneOf('NODE_ENV', NODE_ENVS, 'development'),
    PORT: env.port('PORT', '3000'),
    API_PREFIX: env.string('API_PREFIX', 'api'),
    CORS_ORIGINS: env.list('CORS_ORIGINS', 'http://localhost:5173'),

    DATABASE_URL: env.url('DATABASE_URL', ['postgres:', 'postgresql:']),
    RABBITMQ_URL: env.url('RABBITMQ_URL', ['amqp:', 'amqps:']),

    S3_ENDPOINT: env.url('S3_ENDPOINT', ['http:', 'https:']),
    S3_REGION: env.string('S3_REGION', 'us-east-1'),
    S3_ACCESS_KEY: env.string('S3_ACCESS_KEY'),
    S3_SECRET_KEY: env.string('S3_SECRET_KEY'),
    S3_BUCKET: env.string('S3_BUCKET'),
    S3_FORCE_PATH_STYLE: env.boolean('S3_FORCE_PATH_STYLE', 'true'),
    S3_PUBLIC_PREFIX: env.string('S3_PUBLIC_PREFIX', 'thumbnails'),
    S3_PUBLIC_URL: env.url('S3_PUBLIC_URL', ['http:', 'https:']),
  };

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
