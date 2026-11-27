# Atlas NOS

Monorepo (npm workspaces) do Atlas NOS.

| Pasta      | Stack                                        | Porta |
| ---------- | -------------------------------------------- | ----- |
| `apps/api` | NestJS 12 + TypeScript (ESM)                 | 3000  |
| `apps/web` | React 19 + Vite 8 + TypeScript + Tailwind v4 | 5173  |

## Pré-requisitos

- Node.js >= 22.12 (recomendado 24, veja `.nvmrc`)
- Docker com Docker Compose v2

## Primeiros passos

```bash
npm install          # instala as dependências e cria os .env a partir dos .env.example
npm run docker:up    # sobe Postgres, RabbitMQ e MinIO e espera ficarem saudáveis
npm run dev          # roda API e Web em paralelo (watch mode)
```

- API: http://localhost:3000/api/health
- Web: http://localhost:5173

## Scripts (raiz)

| Script                 | Descrição                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `npm run docker:up`    | Sobe a infra, espera os healthchecks e roda o `minio-init` (falha se algo der errado) |
| `npm run docker:down`  | Derruba os containers (os volumes são preservados)                                    |
| `npm run docker:reset` | Derruba os containers **e apaga os volumes** (perde os dados)                         |
| `npm run docker:ps`    | Status dos containers                                                                 |
| `npm run docker:logs`  | Logs da infra (follow)                                                                |
| `npm run dev`          | API + Web em paralelo                                                                 |
| `npm run dev:api`      | Somente a API (`nest start --watch`)                                                  |
| `npm run dev:web`      | Somente o Web (`vite`)                                                                |
| `npm run build`        | Build de todos os apps                                                                |
| `npm run typecheck`    | Checagem de tipos em todos os apps                                                    |
| `npm run lint`         | Lint (oxlint) em todos os apps                                                        |
| `npm run test`         | Testes (Vitest)                                                                       |
| `npm run env:setup`    | Cria os `.env` que faltam a partir dos `.env.example`                                 |

## Infraestrutura (`docker-compose.yml`)

| Serviço      | Imagem                   | Portas                        | Acesso (padrão)                                       |
| ------------ | ------------------------ | ----------------------------- | ----------------------------------------------------- |
| `postgres`   | `postgis/postgis:16-3.4` | 5432                          | `atlas` / `atlas`, banco `atlasnos`                   |
| `rabbitmq`   | `rabbitmq:3-management`  | 5672 (AMQP), 15672 (painel)   | http://localhost:15672: `atlas` / `atlas`             |
| `minio`      | `pgsty/minio:latest`     | 9000 (API S3), 9001 (console) | http://localhost:9001: `atlasminio` / `atlasminio123` |
| `minio-init` | `pgsty/mc:latest`        | -                             | job único (termina com `Exited (0)`)                  |

`docker compose up -d` puro também funciona. O `npm run docker:up` existe porque `docker compose up --wait`
trata qualquer container encerrado (mesmo com código 0, como o `minio-init`) como falha. Por isso ele espera os
serviços de longa duração e depois roda o `minio-init` em primeiro plano, propagando o código de saída.

Os dados ficam nos volumes nomeados `atlas-nos-postgres-data`, `atlas-nos-rabbitmq-data` e `atlas-nos-minio-data`.

> **Sobre as imagens do MinIO:** as imagens oficiais `minio/minio` e `minio/mc` foram removidas do Docker Hub
> quando a MinIO encerrou a edição comunitária. Usamos `pgsty/minio` e `pgsty/mc`, fork comunitário mantido e
> compatível (mesmas variáveis, portas e comandos).

### MinIO: bucket, política e CORS

O serviço `minio-init` ([`infra/minio/init.sh`](infra/minio/init.sh)) roda a cada `up` e é idempotente:

1. Cria o bucket `atlas-media`.
2. Aplica uma política anônima **somente leitura (`s3:GetObject`) em `atlas-media/thumbnails/*`**. O resto do
   bucket continua privado e a listagem anônima não é permitida.
3. Libera o CORS para `http://localhost:5173`, no nível do servidor (`MINIO_API_CORS_ALLOW_ORIGIN`) e, quando o
   servidor suporta, também no nível do bucket.

Exemplo: `http://localhost:9000/atlas-media/thumbnails/foto.jpg` é público, enquanto
`http://localhost:9000/atlas-media/originals/foto.jpg` responde `403`.

## Variáveis de ambiente

| Arquivo                 | Usado por                                    |
| ----------------------- | -------------------------------------------- |
| `.env.example`          | Docker Compose (credenciais, portas, bucket) |
| `apps/api/.env.example` | API (validado na inicialização)              |
| `apps/web/.env.example` | Web (somente variáveis `VITE_*`, públicas)   |

Os valores padrão dos três arquivos já são consistentes entre si. Se mudar uma credencial ou porta no `.env` da
raiz, atualize também `apps/api/.env`.
