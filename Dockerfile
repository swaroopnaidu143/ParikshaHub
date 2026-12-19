FROM node:24.12.0-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
COPY apps/web/package.json apps/web/
COPY prisma prisma
RUN npm ci
COPY . .
RUN npm run build

FROM build AS runtime
ENV NODE_ENV=production
USER node
CMD ["node", "dist/apps/api-gateway/main.js"]
