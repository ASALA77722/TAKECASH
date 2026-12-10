FROM node:22-bookworm-slim AS build

ARG VITE_SYNTHETIC_PREVIEW=false
ENV VITE_SYNTHETIC_PREVIEW=${VITE_SYNTHETIC_PREVIEW}

WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    TAKECASH_API_HOST=0.0.0.0 \
    TAKECASH_DATABASE_PATH=/var/lib/takecash/data/takecash.sqlite \
    TAKECASH_BACKUP_DIR=/var/lib/takecash/backups \
    TAKECASH_STATIC_DIR=/app/dist
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/server ./server
COPY --from=build --chown=node:node /app/database/sqlite ./database/sqlite
COPY --from=build --chown=node:node /app/dist ./dist
RUN mkdir -p /var/lib/takecash/data /var/lib/takecash/backups \
  && chown -R node:node /var/lib/takecash
USER node
EXPOSE 3001
CMD ["node", "server/api.mjs"]
