# syntax=docker/dockerfile:1
# =============================================================================
# Atlas NOS - API Production Dockerfile (Multi-Stage)
#
# Contexto de build: raiz do monorepo (`.`)
#   docker build -f apps/api/Dockerfile -t atlas-nos-api .
#
# Render / Railway:
#   - Root Directory / Build Context: `.`
#   - Dockerfile Path: `apps/api/Dockerfile`
#   - Healthcheck Path: `/health`
# =============================================================================

FROM node:22-bookworm-slim AS builder

RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Manifestos do monorepo para maximizar cache de dependências
COPY package.json package-lock.json ./
COPY scripts ./scripts
COPY apps/api/package.json ./apps/api/package.json

# Instala dependências exatas do lockfile (incluindo binários Linux glibc para Sharp e Prisma)
RUN npm ci --workspace=@atlas-nos/api --include-workspace-root

# Copia o código-fonte e o schema/migrations do Prisma da API
COPY apps/api ./apps/api

# Gera o Prisma Client e compila o NestJS em apps/api/dist
RUN npm run build -w @atlas-nos/api

# -----------------------------------------------------------------------------
# Estágio final de execução
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runner

RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
WORKDIR /app

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/prisma.config.ts ./apps/api/prisma.config.ts
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder /app/apps/api/dist ./apps/api/dist

WORKDIR /app/apps/api

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "npx --no-install prisma migrate deploy && node dist/main.js"]
