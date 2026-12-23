# Stufe 1: bauen
FROM node:20-bookworm-slim AS bau
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci
COPY tsconfig.base.json ./
COPY shared shared
COPY server server
COPY web web
RUN npm run build && npm prune --omit=dev

# Stufe 2: ausführen
FROM node:20-bookworm-slim
WORKDIR /app
# Der Import großer Feeds (Deutschland) braucht mehr als den Standard-Heap.
ENV NODE_ENV=production DATA_DIR=/data WEB_DIR=/app/web/dist PORT=3000 NODE_OPTIONS=--max-old-space-size=2048
COPY --from=bau /app/package.json ./
COPY --from=bau /app/node_modules node_modules
COPY --from=bau /app/shared/package.json shared/package.json
COPY --from=bau /app/shared/dist shared/dist
COPY --from=bau /app/server/package.json server/package.json
COPY --from=bau /app/server/dist server/dist
COPY --from=bau /app/web/dist web/dist
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=600s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/api/uebersicht').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/dist/start.js"]
