# Folio

Cahier des charges et règles : [CLAUDE.md](CLAUDE.md). Décisions : [docs/decisions.md](docs/decisions.md). Avancement : [docs/avancement.md](docs/avancement.md).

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

L'adresse est `https://<votre domaine>/mcp`.

- **Claude (web, bureau, mobile)** : Paramètres, Connecteurs, ajouter un connecteur personnalisé, coller l'adresse. Folio demande l'équipe et les droits. L'adresse doit être accessible depuis Internet.
- **Claude Code** : `claude mcp add --transport http folio https://<votre domaine>/mcp`, puis `/mcp` pour se connecter.
- **Script** : menu de l'équipe, « Accès MCP », créer un jeton (propriétaire et administrateurs), puis `--header "Authorization: Bearer folio_…"`.

Les connexions se retirent dans « Accès MCP ». Pour un autre programme en ligne que Claude, ajouter son domaine à `MCP_OAUTH_HOSTS`.

## IA

Mettre une clé API Anthropic dans `ANTHROPIC_API_KEY` (`.env` en local, `docker/.env` sur le NAS), puis relancer. Sans clé, l'IA n'apparaît pas. La clé reste sur le serveur. Le modèle (`AI_MODEL`, par défaut `claude-opus-5-5`) et l'effort (`AI_EFFORT`, par défaut `low`) se changent au même endroit.

Dans une page : « / » puis « Demander à l'IA », Espace sur une ligne vide, ou « Demander à l'IA » dans la barre de mise en forme d'une sélection. Le texte n'entre dans la page qu'avec « Accepter » ou « Insérer en dessous ».

### Recherche par le sens

Ctrl K liste aussi, sous « Proches par le sens », les pages qui parlent du même sujet sans contenir les mots cherchés ; l'outil MCP `search_pages` les renvoie dans `similar`. Le calcul se fait sur le serveur, sans clé et sans service extérieur, avec le modèle `multilingual-e5-small` (inclus dans l'image Docker). Une page modifiée est prise en compte en moins d'une minute.

Le modèle occupe environ 400 Mo de mémoire pendant qu'il sert, et se libère après 10 minutes sans usage. `SEMANTIC_SEARCH=off` le désactive. En local, `pnpm models:fetch` le télécharge dans `.cache/models` (à indiquer en chemin absolu dans `EMBEDDINGS_MODELS_DIR`) ; sinon il est téléchargé à la première utilisation.

## NAS

```sh
cp docker/.env.example docker/.env   # puis le remplir
docker compose --env-file docker/.env -f docker/compose.yml up -d --build
```

Le reverse proxy route trois adresses : l'app (28300), la collab en WebSocket (28301) et l'API S3 (28390). Ces ports se changent dans `docker/.env`. Après la création de votre compte, passez `REGISTRATION_ENABLED` à `false` et relancez.

### Mise à jour

```sh
docker/update.sh            # dernière version de main
docker/update.sh <commit>   # une version précise, y compris plus ancienne
```

Le script sauvegarde la base dans `~/folio-backups`, construit la nouvelle version pendant que l'actuelle tourne, puis la remplace. Les images et fichiers (volume `s3`) ne sont pas dans la sauvegarde. Les anciennes sauvegardes ne sont jamais supprimées.

Retour en arrière : `docker/update.sh <commit précédent>`. Si la mise à jour avait changé la base, restaurer d'abord la sauvegarde (les modifications faites depuis sont mises de côté dans `folio_old`) :

```sh
alias folio='docker compose --env-file docker/.env -f docker/compose.yml'
folio stop web collab
folio exec -T db createdb -U folio_owner folio_restored
folio exec -T db pg_restore -U folio_owner -d folio_restored --exit-on-error < ~/folio-backups/<sauvegarde>.dump
folio exec -T db psql -U folio_owner -d postgres -c 'alter database folio rename to folio_old' -c 'alter database folio_restored rename to folio'
docker/update.sh <commit précédent>   # ou, si le code reste le même : folio up -d
```
