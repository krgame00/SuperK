FROM node:22-alpine

WORKDIR /app

# Disable Next.js telemetry
ENV NEXT_TELEMETRY_DISABLED=1

# Install dependencies
COPY package*.json ./
COPY scripts/ ./scripts/
COPY public/ ./public/
RUN npm ci

# Copy source code and build
COPY . .
RUN npm run build

EXPOSE 3000

CMD ["node", ".next/standalone/server.js"]
