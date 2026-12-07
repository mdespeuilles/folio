FROM node:26-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.23.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/collab/package.json apps/collab/
COPY packages/db/package.json packages/db/
COPY packages/editor/package.json packages/editor/
COPY packages/storage/package.json packages/storage/
# Empty stand-in for sharp (see stubs/sharp/package.json): needed by pnpm install.
COPY stubs stubs
RUN pnpm install --frozen-lockfile
COPY apps apps
COPY packages packages
COPY scripts scripts
# Then: only the ONNX Runtime of this image's platform (the package ships all of them, about 150 MB),
# and the embedding model, so that the NAS never downloads it.
RUN pnpm build \
 && pnpm exec esbuild packages/db/src/migrate.ts packages/storage/src/init.ts scripts/import-airtable.ts --bundle --platform=node --format=esm --target=node24 --external:argon2 \
      --outdir=/app/tools --entry-names=[name] --out-extension:.js=.mjs \
      --banner:js="import{createRequire}from'node:module';const require=createRequire(import.meta.url);" \
 && find apps/web/.output/server/node_modules/onnxruntime-node/bin/napi-v6 -mindepth 2 -maxdepth 2 -type d \
      ! -path "*/linux/$(node -p process.arch)" -exec rm -rf {} + \
 && node scripts/fetch-embedding-model.ts /app/models

FROM node:26-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
USER node

FROM runtime AS web
COPY --from=build --chown=node /app/apps/web/.output ./
# Semantic search: the model is in the image, nothing is downloaded at run time.
COPY --from=build --chown=node /app/models ./models
ENV EMBEDDINGS_MODELS_DIR=/app/models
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
