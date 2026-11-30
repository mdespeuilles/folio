FROM node:26-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.23.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/collab/package.json apps/collab/
COPY packages/db/package.json packages/db/
COPY packages/editor/package.json packages/editor/
COPY packages/storage/package.json packages/storage/
RUN pnpm install --frozen-lockfile
COPY apps apps
COPY packages packages
RUN pnpm build \
 && pnpm exec esbuild packages/db/src/migrate.ts packages/storage/src/init.ts --bundle --platform=node --format=esm --target=node24 \
      --outdir=/app/tools --entry-names=[name] --out-extension:.js=.mjs \
      --banner:js="import{createRequire}from'node:module';const require=createRequire(import.meta.url);"

FROM node:26-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
USER node

FROM runtime AS web
COPY --from=build --chown=node /app/apps/web/.output ./
EXPOSE 3000
CMD ["node", "server/index.mjs"]

FROM runtime AS collab
COPY --from=build --chown=node /app/apps/collab/dist/index.mjs ./
EXPOSE 3001
CMD ["node", "index.mjs"]

# One-off jobs: migrations and bucket creation
FROM runtime AS tools
COPY --from=build --chown=node /app/tools ./
COPY --from=build --chown=node /app/packages/db/migrations ./migrations
ENV MIGRATIONS_DIR=/app/migrations
CMD ["node", "migrate.mjs"]
