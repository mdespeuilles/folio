# Folio

Cahier des charges et règles : [CLAUDE.md](CLAUDE.md). Décisions : [docs/decisions.md](docs/decisions.md).

## Développement

Prérequis : Docker, et Node 26 + pnpm 12 (`mise install`).

```sh
pnpm install
cp .env.example .env      # puis remplacer chaque « change-me »
pnpm dev:setup            # Postgres, RustFS, migrations, bucket
pnpm dev                  # http://localhost:3100
```

| Commande | Rôle |
|---|---|
| `pnpm lint` | ESLint, puis contrôle des traductions |
| `pnpm typecheck` | Types de tous les paquets |
| `pnpm test` | Build, tests unitaires, tests d'isolation (base et bucket dédiés) |
| `pnpm test:e2e` | Build, parcours Playwright (`pnpm exec playwright install chromium` la première fois) |
| `pnpm run licenses` | Contrôle des licences de tout l'arbre |
| `pnpm db:generate` / `pnpm db:migrate` | Créer / appliquer les migrations |

## MCP

Dans l'app : menu de l'équipe, « Accès MCP ». Le jeton affiché une seule fois donne accès à cette équipe seulement, en lecture ou en lecture et écriture.

```sh
claude mcp add --transport http folio http://localhost:3100/mcp --header "Authorization: Bearer folio_…"
```

## NAS

```sh
cp docker/.env.example docker/.env   # puis le remplir
docker compose --env-file docker/.env -f docker/compose.yml up -d --build
```

Le reverse proxy route trois adresses : l'app (28300), la collab en WebSocket (28301) et l'API S3 (28390). Ces ports se changent dans `docker/.env`. Après la création de votre compte, passez `REGISTRATION_ENABLED` à `false` et relancez.
