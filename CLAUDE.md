# Folio — espace de documentation type Notion, auto-hébergé

> « Folio » est un nom provisoire.

Application web de type Notion, d'abord personnelle mais conçue pour plusieurs équipes (teams) isolées les unes des autres : pages en blocs, bases de données simplifiées, pages publiques protégeables, IA intégrée et serveur MCP. Elle tourne en Docker sur un NAS. Le code est écrit par Claude Code ; Maxence relit, teste et valide chaque étape.

## Règles non négociables

1. **Licences** : uniquement des dépendances MIT, Apache-2.0, BSD ou ISC.
   - Interdit : tout paquet `@tiptap-pro/*`, Tiptap Cloud, ou tout service SaaS obligatoire.
   - Avant d'ajouter une dépendance absente de la stack ci-dessous, demander.
2. **Fichiers et médias** : toujours via l'API S3, jamais sur le disque de l'app.
   - En local et sur le NAS : RustFS. Plus tard : un vrai S3.
   - La migration doit se faire en changeant uniquement les variables d'environnement.
3. **Langues** : FR (par défaut) et EN dès le premier écran, avec `@nuxtjs/i18n`.
   - Aucune chaîne en dur dans les composants, y compris les messages d'erreur et les textes du menu « / ».
4. **Données portables** : chaque page doit pouvoir s'exporter en Markdown et en JSON. Ne jamais stocker un format illisible hors de l'app.
5. **Une étape à la fois** : suivre la feuille de route. En fin d'étape, livrer :
   - ce qui marche ;
   - comment le tester à la main ;
   - ce qui reste.
   Ne pas commencer l'étape suivante sans validation.
6. **Avant de déclarer une tâche finie**, lancer `pnpm lint`, `pnpm typecheck` et `pnpm test`. Lancer les tests Playwright de l'éditeur s'il a été touché.
7. **Secrets** : jamais de secret dans le code ni dans Git. Tenir `.env.example` à jour.
8. **Isolation par équipe (multi-tenant)** : l'app est multi-équipes dès la première migration, même si Maxence est seul au départ.
   - Toute donnée métier appartient à une équipe : colonne `team_id` NOT NULL, indexée, présente sur chaque table métier.
   - Aucune requête métier sans filtre d'équipe. On passe toujours par un accès aux données qui exige le `team_id` du contexte ; jamais de requête Drizzle « nue » dans une route.
   - Deuxième barrière : Row Level Security Postgres sur les tables métier, avec `SET LOCAL app.team_id` dans chaque transaction. L'app se connecte avec un rôle qui ne contourne pas la RLS.
   - Tout ce qui sort du serveur est aussi isolé : clés S3 préfixées `teams/<team_id>/`, documents Yjs, recherche, export, MCP, IA (contexte et embeddings) et pages publiques.
   - Un identifiant d'une autre équipe renvoie une 404, jamais une 403, pour ne pas révéler qu'il existe.
   - Tests d'isolation obligatoires : pour chaque route API, outil MCP et connexion collab, un test vérifie qu'un membre de l'équipe A ne peut ni lire, ni modifier, ni lister une donnée de l'équipe B.

## Stack

| Rôle | Choix |
|---|---|
| Monorepo | pnpm workspaces, TypeScript strict partout |
| App web | Nuxt 4 + Nuxt UI v4 (Tailwind 4, Reka UI) |
| Éditeur | Tiptap 3, paquets `@tiptap/*` MIT uniquement, dont `@tiptap/extension-drag-handle-vue-3` et `UniqueID` |
| Temps réel | Yjs + Hocuspocus (serveur séparé, même dépôt) |
| Base de données | PostgreSQL 17 + Drizzle ORM (migrations versionnées) |
| Recherche | Plein texte Postgres (`french` + `unaccent`) ; par le sens avec pgvector et des embeddings locaux (`multilingual-e5-small` via `@huggingface/transformers`, `onnxruntime-node`) |
| Médias | API S3 via `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`, `forcePathStyle: true` |
| Stockage objet | RustFS (`rustfs/rustfs`). Port 9000 = API S3, port 9001 = console |
| Auth | `nuxt-auth-utils` (session cookie). Plusieurs utilisateurs et plusieurs équipes ; un utilisateur peut appartenir à plusieurs équipes |
| Mots de passe | argon2 |
| IA | SDK `ai` + `@ai-sdk/anthropic` (fournisseur interchangeable) |
| MCP | `@modelcontextprotocol/sdk`, transport HTTP streamable |
| Tests | Vitest (logique) + Playwright (éditeur, parcours) |
| Desktop (plus tard) | Tauri 2 qui affiche l'app web |

## Structure du dépôt

```
apps/
  web/        Nuxt : interface, API (server/api), pages publiques, endpoint MCP
  collab/     Serveur Hocuspocus : synchro Yjs, persistance Postgres
packages/
  db/         Schéma Drizzle, migrations, client
  editor/     Schéma Tiptap partagé : extensions, nœuds custom, conversions JSON <-> Markdown
              (utilisé par web ET collab ET le MCP)
  storage/    Client S3 : upload, URL signées, suppression
docker/
  compose.yml
  compose.dev.yml
```

## Modèle de données (point de départ)

Toutes les tables sauf `users` portent un `team_id` (uuid, NOT NULL, FK vers `teams`). Les clés étrangères entre tables métier ne doivent jamais relier deux équipes différentes : à vérifier dans l'accès aux données et par des contraintes composites `(team_id, id)` quand c'est possible.

- `users` : id, email, name, password_hash, locale, created_at. Un compte est global ; l'appartenance aux équipes passe par `team_members`.
- `teams` : id, name, slug, icon, color, created_at.
- `team_members` : team_id, user_id, role (`owner`, `admin`, `member`, `guest`), created_at. Clé primaire (team_id, user_id).
- `team_invitations` : id, team_id, email, role, token_hash, invited_by, expires_at, accepted_at.
- La session stocke l'équipe active. Changer d'équipe recharge le contexte ; l'URL contient le slug d'équipe (`/t/:teamSlug/...`).
- `pages` :
  - id (uuid), team_id, parent_id (nullable, même équipe), position (ordre entre pages sœurs) ;
  - title, icon (nom d'icône), color (token de couleur) ;
  - ydoc (bytea, état Yjs), content_json (jsonb, dérivé), content_text (texte dérivé + tsvector) ;
  - created_by, created_at, updated_at, deleted_at (corbeille).
- `databases` : id, team_id, page_id (page hôte), title, icon, color, fields (jsonb : liste typée des champs), views (jsonb).
- `database_rows` : id, team_id, database_id, position, values (jsonb, clé = id du champ).
  - **Une ligne n'est PAS une page.**
  - Types de champ : texte (sur une ou plusieurs lignes), nombre, montant, date, sélection, multi-sélection, case à cocher, URL, fichiers et images (stockent des `files.id`), **relation vers une page** (stocke des `page.id`).
- `files` : id, team_id, page_id, s3_key (toujours sous `teams/<team_id>/`), filename, mime, size, created_at.
- `shares` :
  - id, team_id, page_id, slug (aléatoire, non devinable, unique pour toute l'instance), enabled, include_children ;
  - noindex (défaut true), password_hash (nullable), expires_at (nullable) ;
  - created_at, revoked_at.
- `api_tokens` : id, team_id, user_id, name, token_hash, scopes, last_used_at (pour le MCP). Un token donne accès à une seule équipe.

Rôles (point de départ) : `owner` gère l'équipe et la facturation éventuelle ; `admin` gère membres, partages publics et tokens ; `member` lit et écrit ; `guest` n'accède qu'aux pages qui lui sont partagées (étape ultérieure). Les droits sont vérifiés côté serveur, jamais seulement dans l'interface.

## Éditeur : règles

- Le contenu d'une page est un document Tiptap/ProseMirror unique, synchronisé par Yjs.
  - L'interface présente chaque nœud de premier niveau comme un **bloc** : poignées « + » et « ⋮⋮ », menu « / », glisser-déposer, sélection multiple.
- **UniqueID sur tous les nœuds bloc dès le départ.** Ces identifiants servent aux liens vers un bloc, aux commentaires et aux modifications ciblées via le MCP.
- Les nœuds custom vivent dans `packages/editor`. Chacun fournit :
  - le schéma ;
  - la vue Vue ;
  - l'entrée du menu « / » (libellé i18n, raccourci, icône, couleur) ;
  - la conversion Markdown dans les deux sens.
- Blocs à couvrir, dans l'ordre des étapes :
  - **texte** : paragraphe (gras, italique, souligné, barré, code, lien, surlignage, couleur), titres 1 à 3, citation ;
  - **listes** : à puces, numérotée, à cocher, bloc dépliable ;
  - **mise en valeur** : encadré (info, attention, astuce, danger), code avec coloration et choix du langage, équation, séparateur ;
  - **médias** : image avec légende, fichier joint, signet web, vidéo ou intégration ;
  - **structure** : colonnes (2 à 5), tableau simple, table des matières ;
  - **pages et données** : lien vers une page, sous-page, base de données dans la page (nœud qui référence `databases.id`) ;
  - **mentions inline** : personne, page, date ;
  - **IA** : bloc de génération avec Accepter, Réessayer, Insérer en dessous, Annuler.
- Collage : tests Playwright obligatoires pour un collage depuis Notion (HTML), Google Docs (HTML), du Markdown brut et du texte brut.
- Les médias s'uploadent vers S3 via une URL signée (PUT direct depuis le navigateur). Le document ne stocke que l'id de `files`, jamais d'URL S3 en dur.

## Pages publiques

- Route rendue côté serveur : `/p/:slug`.
- Toujours envoyer l'en-tête `X-Robots-Tag: noindex, nofollow` quand `shares.noindex` est vrai, et ajouter la balise meta équivalente. Ne pas bloquer ces URL dans robots.txt : le noindex ne serait plus lu.
- Mot de passe facultatif :
  - formulaire dédié ;
  - vérification argon2 ;
  - cookie signé valable 30 jours, propre au partage ;
  - limitation du nombre d'essais.
- Un lien révoqué ou expiré renvoie une erreur 404, pas 403, pour ne rien révéler.
- Les sous-pages ne sont visibles que si `include_children` est vrai.
- Les fichiers d'une page publique sont servis par une URL signée de courte durée.

## MCP

- Endpoint `/mcp` dans `apps/web`, transport HTTP streamable.
- Authentification : `Authorization: Bearer <token>`. Le token fixe l'équipe : tous les outils sont limités à cette équipe. Il vient :
  - d'un jeton créé à la main (table `api_tokens`), par `owner` ou `admin` ;
  - ou d'une connexion OAuth (tables `oauth_grants` et `oauth_tokens`), par tout membre pour son propre compte.
- Outils :
  - `search_pages` ;
  - `get_page` (en Markdown, avec les ids de blocs) ;
  - `create_page` ;
  - `update_page` (remplacement complet en Markdown) ;
  - `update_block` / `insert_blocks` / `delete_block` (par id de bloc) ;
  - `list_databases` ;
  - `create_database` / `update_database` (sans suppression) ;
  - `query_database` ;
  - `upsert_rows` ;
  - `list_files` / `get_file` ;
  - `add_file` / `create_upload` (images, vidéos, fichiers).
- Les écritures passent par le document Yjs, via le serveur collab ou une connexion directe Hocuspocus, pour rester synchronisées avec les onglets ouverts.

## Temps réel et isolation

- Le nom d'un document Hocuspocus est `team:<team_id>:page:<page_id>`.
- À la connexion, le serveur collab vérifie un jeton court signé par `web` (utilisateur, équipe, page, rôle, expiration), puis contrôle en base que l'utilisateur est membre de l'équipe et que la page appartient bien à cette équipe. Sinon, la connexion est refusée.
- Un `guest` ou un rôle en lecture seule se connecte en lecture seule.

## IA intégrée

- Clé API et modèle dans les variables d'environnement, aucune clé côté client.
- Réponses en streaming. Le texte généré n'est inséré qu'après « Accepter ».

## Design

L'interface suit les maquettes Claude Design jointes au projet (éditeur, base de données, partage, page publique, catalogue des blocs, états des blocs). Palette inspirée d'AppFlowy, à définir comme tokens dans le thème Nuxt UI :

| Usage | Couleur |
|---|---|
| Texte principal | `#21232A` |
| Texte secondaire | `#6F748C` |
| Texte désactivé ou indice | `#989EB7` |
| Bordures | `#E4E8F5` |
| Séparateurs | `#EDF0F8` |
| Fond barre latérale | `#F8FAFF` |
| Fond de page | `#FFFFFF` |
| Accent : fond de sélection ou survol | `#E3F6FF` |
| Accent : interrupteurs, icônes | `#0092D6` |
| Accent : boutons et liens (contraste suffisant pour du texte blanc) | `#0078C0` |
| Accent vif décoratif (jamais derrière du texte) | `#00B5FF` |
| IA | `#9327FF` sur `#F1E0FF`, texte `#7417D9` |
| Succès | `#248569` sur `#ECF9F5` |
| Attention | `#A35A12` sur `#FFF3D5` |
| Danger | `#C8102E` sur `#FFE8EA` |
| Couleurs d'icônes de page | `#00B5FF` `#9327FF` `#FF7A1A` `#1FB57A` `#3D7CFF` `#FF4F8B` `#00A8A8` `#FFB21E` `#6BBF2F` |

- Police : Inter, et JetBrains Mono pour le code.
- Icônes : Lucide (via Nuxt UI), pas d'emoji dans l'interface.
- Les icônes de page sont des tuiles colorées (fond plein, pictogramme blanc). L'utilisateur choisit l'icône et la couleur.
- Accessibilité : contraste du texte ≥ 4,5:1, navigation au clavier, `aria-label` sur les boutons qui n'ont qu'une icône.

## Docker (cible NAS)

Services de `docker/compose.yml` :

- **`web`** : Nuxt en mode node-server.
- **`collab`** : Hocuspocus, WebSocket.
- **`db`** : `pgvector/pgvector:pg17-trixie` (PostgreSQL 17 avec pgvector).
- **`s3`** : `rustfs/rustfs`.
  - Volume de données dédié.
  - Identifiants par variables d'environnement : ne jamais laisser les identifiants par défaut.
  - Console (9001) non exposée publiquement.
- **`s3-init`** : conteneur ponctuel qui crée le bucket au démarrage.

Le reverse proxy (TLS) est géré hors du projet. Variables S3 : `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_FORCE_PATH_STYLE`.

## Feuille de route

État actuel et prochaine tâche : `docs/avancement.md`, à tenir à jour.

**Étape 1 — Socle et éditeur**
- Monorepo, Docker compose (web, collab, db, s3), auth, i18n FR/EN, thème.
- Multi-équipes dès le schéma : `teams`, `team_members`, `team_id` partout, RLS, accès aux données filtré par équipe, sélecteur d'équipe dans la barre latérale. À l'inscription, une équipe personnelle est créée automatiquement.
- Tests d'isolation entre deux équipes, dès cette étape.
- Barre latérale avec arborescence de pages : créer, renommer, déplacer, icône et couleur, corbeille.
- Éditeur avec les blocs de texte, de listes et de mise en valeur, et l'image (upload S3).
- Menu « / », poignées, glisser-déposer, barre de mise en forme.
- Synchro entre deux onglets.

*Validation* : je l'utilise une journée pour de vraies notes sans perte de données.

**Étape 2 — Reste des blocs** : médias, structure, mentions, export Markdown et JSON, import Markdown, recherche dans l'équipe (Ctrl K, plein texte). Compléments des maquettes : titres repliables, source de citation, déplacement de blocs vers une page, colonnes par glisser-déposer, favoris.

**Étape 3 — Bases de données** : création, champs typés, vue tableau et vue liste, tri, filtre, relation vers une page, bloc « base dans la page ».

**Étape 4 — Pages publiques** : fenêtre de partage, noindex, mot de passe, expiration, révocation.

**Étape 5 — MCP** : tokens, outils listés ci-dessus, tests avec Claude.

**Étape 6 — IA intégrée** : bloc IA, actions sur la sélection, assistant latéral, recherche sémantique (pgvector).

**Étape 7 — Équipes ouvertes** : invitations par e-mail, gestion des membres et des rôles, invités limités à certaines pages, transfert de propriété, suppression d'une équipe avec toutes ses données (base et S3).

**Étape 8 — Desktop** : Tauri 2.

## Conventions

- Commits au format Conventional Commits, en anglais.
- Code en anglais. Textes de l'interface dans les fichiers i18n.
- Composants Vue en `<script setup lang="ts">`.
- Pas de logique métier dans les composants : composables côté client, `server/utils` côté serveur.
- Chaque migration Drizzle est relue avant d'être appliquée.
- Documenter dans `docs/decisions.md` toute décision d'architecture prise en cours de route.
