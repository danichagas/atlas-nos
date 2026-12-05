<div align="center">

# AtlasNós

**Um atlas geográfico privado e colaborativo para casais.**
Marquem no mapa os lugares que contam a história de vocês e selem cápsulas do tempo que só se abrem
quando a data chegar e/ou quando vocês estiverem fisicamente no mesmo ponto.

![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16_+_PostGIS-4169E1?logo=postgresql&logoColor=white)
![RabbitMQ](https://img.shields.io/badge/RabbitMQ-3-FF6600?logo=rabbitmq&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

**Acesse em produção:** `https://<seu-dominio>.vercel.app` _(substitua pela URL pública do deploy na Vercel)_

</div>

---

## Sumário

- [Galeria](#galeria)
- [Principais funcionalidades](#principais-funcionalidades)
- [Arquitetura do sistema](#arquitetura-do-sistema)
- [Stack tecnológica](#stack-tecnológica)
- [Estrutura do monorepo](#estrutura-do-monorepo)
- [Como executar localmente](#como-executar-localmente)
- [Variáveis de ambiente](#variáveis-de-ambiente)
- [Deploy em produção](#deploy-em-produção)
- [Testes e qualidade](#testes-e-qualidade)
- [Referência rápida da API](#referência-rápida-da-api)

---

## Galeria

<!-- As imagens abaixo devem ficar em ./docs/screenshots/ (mapa-principal.png, tela-login.png, tela-cadastro.png). -->

### Mapa principal

![Mapa principal do AtlasNós](./docs/screenshots/mapa-principal.png)

Mapa interativo em tela cheia com tema escuro, barra superior em _glassmorphism_ com a identidade do casal
(avatares e apelidos dos dois parceiros), filtros de **Memórias** e **Cápsulas**, busca rápida **"Ir para
cidade..."**, índice de lugares marcados, seletor de camadas cartográficas e o contador de **tempo juntos**
(anos e dias). Os pins rosados são memórias abertas; os âmbar são cápsulas ainda seladas.

### Tela de login

![Tela de login do AtlasNós](./docs/screenshots/tela-login.png)

Acesso com e-mail e senha (JWT), com a apresentação editorial do produto e o astrolábio interativo que reage ao
cursor.

### Tela de cadastro

![Tela de cadastro do AtlasNós](./docs/screenshots/tela-cadastro.png)

Criação de conta individual com **Nome de usuário** e o apelido opcional **"Como seu amor te chama"**. Depois do
cadastro, a pessoa funda um novo Atlas (gerando um código de convite de 6 caracteres) ou entra no Atlas do
parceiro usando esse código.

---

## Principais funcionalidades

### Mapa interativo

- Mapa em tela cheia (Leaflet) com **5 camadas cartográficas** selecionáveis: Google Escuro (padrão), Google
  Padrão, Google Satélite, Nocturne e Ruas. A preferência fica salva no `localStorage`.
- **Busca rápida de cidades e bairros** na barra superior (Photon + Nominatim, priorizando o Brasil) e busca de
  estabelecimentos/endereços ao criar uma memória. A última cidade visitada é lembrada entre sessões.
- **Contador de tempo juntos** (anos e dias) calculado a partir da data de início do casal, editável nas
  configurações.

### Memórias vivas e cápsulas do tempo

- **Memórias**: título, relato, data, nome do lugar, coordenadas e fotografia, abertas imediatamente para o casal.
- **Cápsulas do tempo**: o conteúdo (texto e fotos) fica **retido no servidor** até que as condições sejam
  cumpridas:
  - **Data futura** (`unlockAt`), e/ou
  - **Proximidade física real**: a API valida a posição enviada pelo navegador contra o ponto da cápsula com
    PostGIS (`ST_DWithin` sobre `geography(Point, 4326)`), dentro do raio configurado (`unlockRadiusMeters`).
- Enquanto a cápsula está selada, a API **nunca** devolve `content` ou `media`: só os metadados públicos (título,
  lugar, data de abertura e raio).
- Edição de memórias e cápsulas (`PATCH /memories/:id`) respeitando essas regras: numa cápsula selada só os
  metadados públicos podem ser alterados.

### Fotografias e armazenamento

- **Upload direto do navegador para o storage privado** (MinIO local / Cloudflare R2 em produção) por meio de
  **Presigned PUT URLs**. O arquivo não passa pela API. O cliente S3 usa `requestChecksumCalculation:
'WHEN_REQUIRED'` para evitar headers de checksum que quebram o preflight CORS no R2.
- **Ajuste de enquadramento** da foto (`positionX`, `positionY`, `zoom`) salvo junto com a mídia.
- **Processamento assíncrono de thumbnails**: a API publica um job na fila `media.process` do RabbitMQ; o worker
  gera uma miniatura **WebP** (400 px de largura, qualidade 80) com **Sharp**. Falhas transitórias são
  reenfileiradas e, após 3 tentativas, o job vai para a DLQ `media.process.dlq`.
- **Presigned GET URLs** temporárias para thumbnails e avatares quando o bucket é 100% privado.

### Casal, contas e segurança

- **Multi-tenancy estrito por casal** (`coupleId`): toda consulta é isolada pelo casal do usuário autenticado, com
  guard dedicado.
- **Convite por código único** de 6 caracteres e limite de 2 membros por Atlas.
- **Avatares sincronizados entre os parceiros**: cada membro vê a foto de perfil do outro (URLs assinadas para
  todos os membros e autores de memórias).
- **Nome de usuário e apelido** separados, com o apelido em destaque nas telas compartilhadas.
- **Zona de perigo** com confirmação em duas etapas: encerrar o Atlas do casal (apaga memórias, cápsulas e
  objetos do storage, mantendo as contas) ou excluir a conta pessoal.
- Exclusões removem com segurança os objetos correspondentes no storage (`originals/` e `thumbnails/`).
- Hardening da API: `helmet`, CORS por lista de origens, `ValidationPipe` com whitelist, limite de payload e
  rate limiting global (120 req/min) com limites mais rígidos em cadastro, login, pareamento e desbloqueio.

---

## Arquitetura do sistema

```mermaid
flowchart LR
    subgraph Cliente["Cliente Web - React + Vite"]
        UI["SPA: mapa Leaflet, TanStack Query"]
    end

    subgraph Backend["API REST e Worker - NestJS"]
        API["Controllers REST: auth, couples, memories, media"]
        Storage["StorageService: AWS SDK S3"]
        Worker["MediaProcessor: Sharp para WebP"]
    end

    DB[("PostgreSQL + PostGIS")]
    MQ[["RabbitMQ / CloudAMQP: fila media.process"]]
    S3[("Object Storage privado: MinIO / Cloudflare R2")]

    UI -- "1. HTTPS + JWT" --> API
    API -- "Prisma ORM + SQL PostGIS ST_DWithin" --> DB
    API -- "2. Gera Presigned PUT URL" --> Storage
    Storage -. "URL assinada" .-> UI
    UI -- "3. PUT direto do arquivo" --> S3
    API -- "4. Registra mídia e publica job" --> MQ
    MQ -- "5. Consome job" --> Worker
    Worker -- "6. Lê original e grava thumbnail WebP" --> S3
    Worker -- "7. Atualiza status da mídia" --> DB
    API -- "Presigned GET URLs para thumbnails e avatares" --> UI
```

**Fluxo de upload de uma fotografia**

1. O front-end pede uma Presigned PUT URL (`POST /api/media/presigned-url`), informando nome, MIME type e
   tamanho. A API valida o tipo (JPEG, PNG ou WebP) e o limite de tamanho.
2. O navegador envia o arquivo **diretamente** para o bucket privado (`originals/<coupleId>/<uuid>.<ext>`),
   apenas com o header `Content-Type`.
3. Ao salvar a memória, a API grava o registro `Media` com status `PENDING` e publica um job em `media.process`.
4. O worker baixa o original, gera a miniatura WebP em `thumbnails/...` e marca a mídia como `PROCESSED` (ou
   `FAILED` após esgotar as tentativas). Mídias de cápsulas ainda seladas têm a miniatura adiada.

---

## Stack tecnológica

| Camada                                | Tecnologias                                                                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Front-end Web**                     | React 19, TypeScript, Vite 8, Tailwind CSS 4, Leaflet + React Leaflet 5, TanStack Query 5, React Router 7, Lucide Icons               |
| **Back-end & Worker**                 | NestJS 12 (ESM), TypeScript, class-validator / class-transformer, JWT (`@nestjs/jwt`), bcryptjs, Helmet, `@nestjs/throttler`, Swagger |
| **Banco de Dados & Geoprocessamento** | PostgreSQL 16 + PostGIS 3.4, Prisma ORM 7 (`@prisma/adapter-pg`), tipo `geography(Point, 4326)` com índice GiST                       |
| **Mensageria & Storage**              | RabbitMQ 3 (`amqplib`), Sharp, AWS SDK v3 (`@aws-sdk/client-s3` + `s3-request-presigner`), MinIO (local), Cloudflare R2 (produção)    |
| **Infraestrutura & Deploy**           | Docker / Docker Compose, Vercel (Web), Render (API em Docker), Neon (PostgreSQL + PostGIS), CloudAMQP (RabbitMQ), Cloudflare R2       |
| **Qualidade**                         | Vitest, Oxlint, Prettier, TypeScript em modo estrito                                                                                  |

---

## Estrutura do monorepo

Monorepo com **npm workspaces**:

```text
atlas-nos/
├── apps/
│   ├── api/                  # API REST + worker de mídia (NestJS)
│   │   ├── prisma/           # schema.prisma e migrations SQL (PostGIS)
│   │   ├── src/
│   │   │   ├── auth/         # cadastro, login, perfil, avatar, JWT guard
│   │   │   ├── couples/      # criação, convite, configurações e exclusão do casal
│   │   │   ├── memories/     # memórias, cápsulas e regras de desbloqueio
│   │   │   ├── storage/      # Presigned URLs e operações no S3/R2
│   │   │   ├── queue/        # publisher/consumer RabbitMQ e geração de thumbnails
│   │   │   ├── health/       # healthcheck público
│   │   │   ├── common/       # guards, filtros e tipos compartilhados
│   │   │   └── config/       # validação das variáveis de ambiente
│   │   ├── Dockerfile        # imagem de produção (multi-stage)
│   │   └── .env.example
│   └── web/                  # SPA React + Vite + Tailwind
│       ├── src/
│       │   ├── features/     # auth, couples (onboarding), map, profile
│       │   ├── components/   # componentes reutilizáveis (avatar, foto enquadrada...)
│       │   ├── lib/          # cliente HTTP, geocodificação, camadas do mapa, datas
│       │   └── types/        # contratos da API
│       ├── vercel.json       # rewrite de SPA
│       └── .env.example
├── infra/minio/init.sh       # cria bucket, política pública de thumbnails e CORS no MinIO
├── scripts/setup-env.mjs     # gera os .env a partir dos .env.example
├── docs/screenshots/         # capturas de tela usadas neste README
├── docker-compose.yml        # PostGIS, RabbitMQ e MinIO para desenvolvimento
└── .env.example              # variáveis do Docker Compose
```

---

## Como executar localmente

### Pré-requisitos

- **Node.js 22.12+** (o `.nvmrc` recomenda a versão 24)
- **Docker** com **Docker Compose v2**

### Passo a passo

```bash
# 1. Clone o repositório
git clone https://github.com/danichagas/atlas-nos.git
cd atlas-nos

# 2. Instale as dependências
#    (o postinstall já cria .env, apps/api/.env e apps/web/.env a partir dos .env.example)
npm install

# 3. (Opcional) Recrie os .env que estiverem faltando
npm run env:setup

# 4. Suba a infraestrutura local (PostGIS, RabbitMQ e MinIO) e aguarde os healthchecks
npm run docker:up

# 5. Aplique as migrations do Prisma no banco local
npm run prisma:deploy -w @atlas-nos/api

# 6. Rode API e Web em paralelo (watch mode)
npm run dev
```

> [!NOTE]
> `docker compose up -d` também funciona. O `npm run docker:up` existe porque `docker compose up --wait` trata
> como falha qualquer container encerrado, mesmo com código 0 (caso do job `minio-init`). Por isso o script espera
> os serviços de longa duração e depois roda o `minio-init` em primeiro plano.

Durante o desenvolvimento, use `npm run prisma:migrate -w @atlas-nos/api` (`prisma migrate dev`) para criar novas
migrations a partir de mudanças no `schema.prisma`.

### URLs e portas locais

| Serviço                 | URL                                 | Credenciais padrão (somente local) |
| ----------------------- | ----------------------------------- | ---------------------------------- |
| Web (Vite)              | http://localhost:5173               | -                                  |
| API REST                | http://localhost:3000/api           | JWT via `/api/auth/login`          |
| Health check            | http://localhost:3000/health        | -                                  |
| Swagger (fora de prod.) | http://localhost:3000/docs          | -                                  |
| RabbitMQ Management     | http://localhost:15672              | `atlas` / `atlas`                  |
| MinIO Console           | http://localhost:9001               | `atlasminio` / `atlasminio123`     |
| MinIO API S3            | http://localhost:9000               | -                                  |
| PostgreSQL + PostGIS    | `localhost:5432` (banco `atlasnos`) | `atlas` / `atlas`                  |

> [!WARNING]
> As credenciais acima são placeholders públicos, válidos **apenas** para o ambiente local. Todas as portas do
> Docker Compose ficam vinculadas a `127.0.0.1`. Nunca reutilize esses valores em produção (a própria API recusa
> as credenciais padrão quando `NODE_ENV=production`).

### Scripts da raiz

| Script                 | Descrição                                                                         |
| ---------------------- | --------------------------------------------------------------------------------- |
| `npm run dev`          | API + Web em paralelo (`concurrently`)                                            |
| `npm run dev:api`      | Somente a API (`nest start --watch`)                                              |
| `npm run dev:web`      | Somente o Web (`vite`)                                                            |
| `npm run build`        | Build de todos os apps                                                            |
| `npm run typecheck`    | Checagem de tipos em todos os apps                                                |
| `npm run lint`         | Oxlint em todos os apps                                                           |
| `npm run test`         | Testes (Vitest)                                                                   |
| `npm run format`       | Prettier em todo o repositório                                                    |
| `npm run env:setup`    | Cria os `.env` que faltam a partir dos `.env.example`                             |
| `npm run docker:up`    | Sobe a infra, espera os healthchecks e roda o `minio-init`                        |
| `npm run docker:down`  | Derruba os containers (preserva os volumes)                                       |
| `npm run docker:reset` | Derruba os containers **e apaga os volumes** (todos os dados locais são perdidos) |
| `npm run docker:ps`    | Status dos containers                                                             |
| `npm run docker:logs`  | Logs da infraestrutura (follow)                                                   |

### MinIO: bucket, política e CORS

O job `minio-init` ([`infra/minio/init.sh`](infra/minio/init.sh)) roda a cada `up` e é idempotente:

1. Cria o bucket `atlas-media`.
2. Aplica uma política anônima **somente leitura** (`s3:GetObject`) em `atlas-media/thumbnails/*`. O restante do
   bucket continua privado.
3. Libera o CORS para `http://localhost:5173`.

> As imagens oficiais `minio/minio` e `minio/mc` foram removidas do Docker Hub. O projeto usa `pgsty/minio` e
> `pgsty/mc`, um fork comunitário compatível (mesmas variáveis, portas e comandos).

---

## Variáveis de ambiente

São três arquivos `.env.example`, já consistentes entre si:

| Arquivo                 | Usado por                                    |
| ----------------------- | -------------------------------------------- |
| `.env.example`          | Docker Compose (credenciais, portas, bucket) |
| `apps/api/.env.example` | API (validado na inicialização)              |
| `apps/web/.env.example` | Web (apenas variáveis `VITE_*`, públicas)    |

### API (`apps/api/.env`)

| Variável              | Obrigatória | Padrão local                                                     | Descrição                                                                             |
| --------------------- | ----------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `NODE_ENV`            | Não         | `development`                                                    | `development`, `test` ou `production`                                                 |
| `PORT`                | Não         | `3000`                                                           | Porta HTTP (Render injeta automaticamente)                                            |
| `API_PREFIX`          | Não         | `api`                                                            | Prefixo global das rotas (`/health` continua público na raiz)                         |
| `CORS_ORIGINS`        | Não         | `http://localhost:5173`                                          | Origens permitidas, separadas por vírgula (sem `*`)                                   |
| `JWT_SECRET`          | Sim (prod.) | placeholder de desenvolvimento                                   | Segredo forte com no mínimo 32 caracteres                                             |
| `JWT_EXPIRES_IN`      | Não         | `7d`                                                             | Validade do token                                                                     |
| `DATABASE_URL`        | Sim         | `postgresql://atlas:atlas@localhost:5432/atlasnos?schema=public` | PostgreSQL com PostGIS                                                                |
| `RABBITMQ_URL`        | Sim         | `amqp://atlas:atlas@localhost:5672`                              | `amqp://` local ou `amqps://` (CloudAMQP)                                             |
| `S3_ENDPOINT`         | Sim         | `http://localhost:9000`                                          | Endpoint S3 compatível (MinIO / R2)                                                   |
| `S3_REGION`           | Não         | `us-east-1`                                                      | Região (use `auto` no R2)                                                             |
| `S3_ACCESS_KEY`       | Sim         | `atlasminio`                                                     | Access key do storage                                                                 |
| `S3_SECRET_KEY`       | Sim         | `atlasminio123`                                                  | Secret key do storage                                                                 |
| `S3_BUCKET`           | Sim         | `atlas-media`                                                    | Nome do bucket                                                                        |
| `S3_FORCE_PATH_STYLE` | Não         | `true`                                                           | `true` para MinIO, `false` para Cloudflare R2 / AWS S3                                |
| `S3_PUBLIC_PREFIX`    | Não         | `thumbnails`                                                     | Prefixo das miniaturas                                                                |
| `S3_PUBLIC_URL`       | Não         | `http://localhost:9000/atlas-media`                              | URL pública do bucket/CDN. Se vazia, a API assina Presigned GET URLs (bucket privado) |

### Web (`apps/web/.env`)

| Variável                | Obrigatória | Padrão local                                   | Descrição                                                        |
| ----------------------- | ----------- | ---------------------------------------------- | ---------------------------------------------------------------- |
| `VITE_API_URL`          | Sim         | `http://localhost:3000/api`                    | URL base da API, incluindo o prefixo                             |
| `VITE_MEDIA_PUBLIC_URL` | Não         | `http://localhost:9000/atlas-media/thumbnails` | URL pública das miniaturas (quando o bucket tem leitura pública) |
| `VITE_CARTO_API_KEY`    | Não         | _(vazio)_                                      | Chave gratuita da CARTO para a camada Nocturne                   |

> [!CAUTION]
> Tudo que começa com `VITE_` é embutido no bundle e fica visível no navegador. Nunca coloque segredos no
> `.env` do front-end, e nunca versione arquivos `.env`.

---

## Deploy em produção

```mermaid
flowchart LR
    User["Navegador"] --> Vercel["Vercel: apps/web"]
    Vercel -- "VITE_API_URL" --> Render["Render: API NestJS em Docker"]
    Render --> Neon[("Neon: PostgreSQL + PostGIS")]
    Render --> CloudAMQP[["CloudAMQP: RabbitMQ"]]
    Render --> R2[("Cloudflare R2: bucket privado")]
    User -- "PUT / GET via Presigned URL" --> R2
```

| Componente       | Plataforma    | Configuração principal                                                                                                                                                            |
| ---------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Web**          | Vercel        | Root Directory `apps/web`, preset **Vite**, `VITE_API_URL=https://<api>.onrender.com/api`. O `vercel.json` reescreve as rotas para `index.html`                                   |
| **API + Worker** | Render        | Build Context `.` e Dockerfile `apps/api/Dockerfile`, Health Check Path `/health`. O container roda `prisma migrate deploy` antes de iniciar                                      |
| **Banco**        | Neon          | `DATABASE_URL` com `sslmode=require` e extensão `postgis` habilitada                                                                                                              |
| **Mensageria**   | CloudAMQP     | `RABBITMQ_URL=amqps://...`                                                                                                                                                        |
| **Storage**      | Cloudflare R2 | `S3_FORCE_PATH_STYLE=false`, `S3_PUBLIC_URL` vazio (bucket privado com URLs assinadas) e CORS do bucket liberando `PUT`/`GET` para a origem da Vercel com o header `Content-Type` |

Também é necessário definir `NODE_ENV=production`, um `JWT_SECRET` forte e `CORS_ORIGINS` com o domínio da Vercel.

---

## Testes e qualidade

```bash
# Checagem de tipos (API e Web)
npm run typecheck

# Lint com Oxlint (API e Web)
npm run lint

# Testes unitários da API (Vitest)
npm run test
# ou apenas a API
npm test -w @atlas-nos/api

# Build de produção (gera o Prisma Client, compila o NestJS e gera o bundle do Vite)
npm run build

# Formatação
npm run format:check
```

A suíte de testes da API (Vitest) cobre:

- Autenticação, cadastro, perfil e avatar (`auth.service.spec.ts`, `jwt-auth.guard.spec.ts`)
- Isolamento multi-tenant por casal (`couple-isolation.guard.spec.ts`)
- Criação, pareamento e exclusão do casal (`couples.service.spec.ts`)
- Regras de selagem e desbloqueio de cápsulas por data e raio PostGIS (`capsule-security.spec.ts`,
  `memories.service.spec.ts`)
- Presigned URLs e limpeza do storage (`storage.service.spec.ts`)
- Fila RabbitMQ, retentativas, DLQ e geração de thumbnails (`queue.service.spec.ts`,
  `media-processor.service.spec.ts`)
- Validação das variáveis de ambiente, filtro global de exceções e health check

O front-end ainda não tem suíte de testes automatizados; sua qualidade é verificada por `typecheck`, `lint` e
`build`.

---

## Referência rápida da API

Todas as rotas usam o prefixo `/api` e exigem `Authorization: Bearer <token>`, exceto cadastro, login e health
check. Fora de produção, a documentação interativa (Swagger) fica em `/docs`.

| Método   | Rota                            | Descrição                                                  |
| -------- | ------------------------------- | ---------------------------------------------------------- |
| `POST`   | `/auth/register`                | Cria uma conta (`name`, `nickname` opcional)               |
| `POST`   | `/auth/login`                   | Autentica e retorna o JWT                                  |
| `GET`    | `/auth/me`                      | Perfil do usuário autenticado                              |
| `PATCH`  | `/auth/me`                      | Atualiza nome de usuário e/ou apelido                      |
| `DELETE` | `/auth/me`                      | Exclui a conta                                             |
| `POST`   | `/auth/me/avatar/presigned-url` | Gera a URL de upload do avatar                             |
| `PATCH`  | `/auth/me/avatar`               | Confirma o novo avatar                                     |
| `DELETE` | `/auth/me/avatar`               | Remove o avatar                                            |
| `POST`   | `/couples`                      | Cria o Atlas do casal e o código de convite                |
| `POST`   | `/couples/join`                 | Entra em um Atlas pelo código de convite                   |
| `GET`    | `/couples/me`                   | Dados do casal, membros e estatísticas                     |
| `PATCH`  | `/couples/me`                   | Atualiza o nome e/ou a data de início do casal             |
| `DELETE` | `/couples/me`                   | Encerra o Atlas (memórias, cápsulas e mídias)              |
| `POST`   | `/media/presigned-url`          | Gera a Presigned PUT URL de uma fotografia                 |
| `POST`   | `/memories`                     | Cria uma memória ou cápsula do tempo                       |
| `GET`    | `/memories`                     | Lista as memórias do casal (cápsulas seladas sem conteúdo) |
| `PATCH`  | `/memories/:id`                 | Edita uma memória ou cápsula                               |
| `DELETE` | `/memories/:id`                 | Exclui uma memória ou cápsula e seus objetos no storage    |
| `POST`   | `/memories/:id/attempt-unlock`  | Tenta abrir uma cápsula (data + `ST_DWithin`)              |
| `GET`    | `/health` (sem prefixo)         | Health check público                                       |
