# Spice Courtyard Backend — Multi-stage Production Dockerfile (Persistent Node.js + Express + Socket.IO)
# Database: Supabase PostgreSQL 17 ONLY (TLS required in production via ?sslmode=require).
# Never bake .env files or real secrets into this image.

FROM node:22-bookworm-slim AS builder
WORKDIR /app

# OpenSSL & CA certs required by Prisma engines and PostgreSQL TLS connections
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY prisma-postgresql ./prisma-postgresql
RUN npm ci
RUN npx prisma generate --schema=prisma-postgresql/schema.prisma

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=5000
ENV TZ=Asia/Kolkata

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy generated PostgreSQL Prisma Client, schema & application source
COPY --from=builder /app/generated/postgresql ./generated/postgresql
COPY prisma-postgresql ./prisma-postgresql
COPY src ./src

# Run strictly as non-root user
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
