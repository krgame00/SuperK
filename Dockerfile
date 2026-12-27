FROM node:22-alpine

WORKDIR /app

# Disable Next.js telemetry and prevent .env* baking inside Docker images
ENV NEXT_TELEMETRY_DISABLED=1
ENV SUPERK_SKIP_STANDALONE_ENV_COPY=1

# Install dependencies
COPY package*.json ./
COPY scripts/ ./scripts/
COPY public/ ./public/
RUN npm ci

# Copy source code and build
COPY . .
RUN npm run build && chown -R node:node /app

USER node

EXPOSE 3000

CMD ["node", ".next/standalone/server.js"]
