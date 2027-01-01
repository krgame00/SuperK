FROM node:22-alpine AS builder

WORKDIR /app

# Disable Next.js telemetry and prevent .env* baking inside Docker images
ENV NEXT_TELEMETRY_DISABLED=1
ENV SUPERK_SKIP_STANDALONE_ENV_COPY=1
ENV SUPERK_SKIP_STANDALONE_PREV=1

# Install dependencies
COPY package*.json ./
COPY scripts/ ./scripts/
COPY public/ ./public/
RUN npm ci

# Copy source code and produce the standalone runtime bundle
COPY . .
RUN npm run build

# Minimal runtime stage excluding devDependencies and source files (OPS-F04)
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

COPY --from=builder --chown=node:node /app/.next/standalone ./
RUN mkdir -p /app/saved_projects /app/logs && chown -R node:node /app/saved_projects /app/logs

USER node

EXPOSE 3000

CMD ["node", "server.js"]
