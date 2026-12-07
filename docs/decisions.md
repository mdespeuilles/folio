# Décisions d'architecture

Une entrée par décision prise en cours de route : le choix, la raison, la conséquence.

## Étape 1

### Dépendances et licences
- **`pg` au lieu de `postgres.js`** : `postgres.js` est sous Unlicense, hors liste.
- Ajouts validés par Maxence (30/11/2026) : `pg`, `katex`, `lowlight`, `highlight.js`, `zod`, `eslint` + `@nuxt/eslint-config`, `esbuild`, `@iconify-json/lucide`, `happy-dom`, `@types/*`.
- `marked` (MIT) est déclaré dans `packages/editor` : c'est déjà la dépendance de `@tiptap/markdown`. Il faut une instance privée, sinon les tokenizers s'accumulent dans l'instance globale.
- Les polices Inter et JetBrains Mono sont sous SIL OFL 1.1 (accepté). Elles sont téléchargées au build et servies par l'app.
- `pnpm licenses` contrôle tout l'arbre installé. Les exceptions, toutes transitives de la stack imposée, sont dans `scripts/check-licenses.ts` : `lightningcss` (MPL-2.0, accepté), `caniuse-lite`, `argparse`, `tosource`, `@speed-highlight/core`, `vaul-vue` (MIT d'après son dépôt), et trois paquets de données du linter.
- TypeScript 6.0 : `typescript-eslint` ne prend pas encore en charge TypeScript 7.

### Accès aux données
- `@folio/db` n'exporte pas Drizzle. Les données métier ne s'atteignent que par `withTeam(teamId, …)`, qui ouvre une transaction, pose `app.team_id` (équivalent de `SET LOCAL`) et donne des dépôts filtrés. ESLint interdit `drizzle-orm` et `pg` hors de `packages/db`.
- Deux rôles Postgres : `folio_owner` (migrations) et `folio_app` (sans BYPASSRLS, ne possède aucune table). `web` et `collab` refusent de démarrer avec un rôle trop puissant (en développement, `web` affiche seulement l'erreur).
- `teams` et `team_members` ont une politique de lecture supplémentaire par `app.user_id`, nécessaire pour lister ses équipes. L'écriture reste limitée à l'équipe du contexte.
- `users` est la seule table globale, sans RLS.
- Seules les tables utiles à l'étape 1 existent. Un test échoue si une nouvelle table n'a pas de `team_id` NOT NULL et indexé, et une RLS forcée.

### API
- Les routes métier sont sous `/api/t/:team/…` : l'équipe vient de l'URL, pas de la session. Deux onglets peuvent être ouverts sur deux équipes. La session ne mémorise que la dernière équipe, pour la redirection.
- `defineTeamHandler` est l'entrée unique de ces routes. Un test échoue si une route n'a pas son cas d'isolation.
- Le slug d'équipe porte un suffixe aléatoire : la RLS empêche de vérifier qu'un slug est pris par une autre équipe.
- Les invités (`guest`) reçoivent une 404 partout, car aucune page ne peut encore leur être partagée (étape 7).
- `nuxt-auth-utils` 0.6 utilise `NUXT_APP_SECRET` ; `NUXT_SESSION_PASSWORD` n'existe plus.

### Pages
- `position` est un entier, renuméroté à chaque déplacement. Un verrou consultatif par équipe empêche deux déplacements simultanés de créer un cycle.
- Mettre une page à la corbeille donne la même date à tout son sous-arbre ; la restauration ramène exactement cet ensemble.
- À la suppression définitive, un fichier encore affiché par une autre page lui est rattaché ; sinon son objet S3 est supprimé après le commit.
- Couverture : un fichier envoyé sur la page elle-même, référencé par une clé composite `(team_id, cover_file_id)`. Remplacée ou retirée, elle est supprimée de S3, sauf si une page l'affiche encore.
- Le titre est en base et non dans le document Yjs. Les onglets ouverts sur la page sont prévenus par un message `meta-changed`, les autres se mettent à jour au retour du focus.

### Temps réel
- Le jeton collab est un HMAC-SHA256 de 60 secondes (`@folio/db/collab-token`), redemandé à chaque reconnexion. L'appartenance et la page sont revérifiées en base à la connexion.
- Le premier paragraphe est créé par le serveur, et l'éditeur n'est monté qu'après la synchronisation : deux onglets ne créent jamais chacun le leur.
- Un document quitté avec des changements non envoyés reste ouvert en mémoire jusqu'à leur envoi. Fermer l'onglet affiche un avertissement.
- L'enregistrement en base a lieu au plus tard 10 secondes après une frappe, et dès que le dernier onglet se ferme. En cas d'échec il est retenté ; le document reste en mémoire.
- Limite : retirer un membre ne coupe pas ses connexions déjà ouvertes (à traiter à l'étape 7).

### Éditeur
- Les couleurs sont stockées sous forme de noms (`red`, `blue`…), jamais de code hexadécimal.
- Markdown : encadrés en alertes GitHub (`> [!NOTE]`), bloc dépliable en `<details>`, image en `![légende](folio-file:<id>)`, couleurs en HTML. Les couleurs de bloc et les ids n'existent que dans le JSON.
- Limite : sans DOM, `@tiptap/markdown` lit le HTML en ligne (couleurs de texte) comme du texte. À régler avant l'import côté serveur (étapes 2 et 5).
- Une image collée depuis un autre site est copiée dans notre S3 si le navigateur peut la lire. Sinon un emplacement garde son adresse. Le SVG est refusé, car il peut contenir du script.
- Encadré : sa première ligne n'a pas de poignée propre, la couleur et le déplacement s'appliquent à la boîte entière. L'icône choisie et les couleurs n'existent que dans le JSON.
- Équation : les délimiteurs collés (`\[…\]`, `$$…$$`) sont retirés ; seul le LaTeX est stocké.
- Image : la largeur (en pixels, bornée à la page) et le rognage (fractions de l'original) sont des attributs du bloc ; le fichier S3 n'est jamais modifié. En Markdown, ils vont dans le titre de l'image (`"width=400 crop=…"`).

### Stockage
- `S3_PUBLIC_ENDPOINT` (facultatif) s'ajoute aux variables S3 : dans Docker, le navigateur ne peut pas joindre `http://s3:9000`.
- Le bucket reste privé. La taille et le type du fichier font partie de la signature d'envoi, et l'envoi est confirmé par un `HEAD`.

### Docker
- Un service ponctuel `migrate` s'ajoute à la liste prévue ; `web` et `collab` l'attendent. `s3-init` réutilise la même image plutôt que `minio/mc` (AGPL).

## Étape 2

- La recherche Ctrl K, présente dans les maquettes mais absente de la feuille de route, est ajoutée à l'étape 2 (validé par Maxence). Elle s'appuie sur l'index plein texte créé à l'étape 1 ; la recherche sémantique reste à l'étape 6.

### Schéma et synchro
- Un onglet resté ouvert sur une ancienne version supprimerait du document partagé les blocs qu'il ne connaît pas. `SCHEMA_VERSION` (packages/editor) est exigé pour obtenir un jeton collab ; sinon 409 et message « rechargez la page ». À augmenter à chaque nœud ajouté ou retiré.
- Les colonnes sont `column+` et non `column{2,5}` : deux retraits simultanés pourraient n'en laisser qu'une, et Yjs efface les nœuds qui ne respectent pas le schéma. La limite de 5 est dans l'interface.
- Les cellules d'un tableau simple ne contiennent que du texte : le tableau a toujours une forme Markdown.

### Blocs
- Dépendance ajoutée : `@tiptap/extension-table` (MIT). Mentions, colonnes, table des matières, ZIP et lecture des signets sont écrits dans le projet.
- Markdown : un bloc fichier, signet, intégration ou lien de page est un lien seul sur sa ligne, dont le titre commence par `folio:`. Mentions : liens `folio-user:`, `folio-page:`, `folio-date:`. Colonnes : contenu à la suite, entre commentaires HTML. Table des matières : `[TOC]`.
- Lien vers une page et sous-page sont le même nœud ; l'affichage dépend du parent de la page liée. Le titre affiché est toujours le titre actuel.
- Intégration : seuls des lecteurs connus sont affichés, et l'adresse de l'iframe est reconstruite (`embed.ts`), jamais lue dans le document. Les autres adresses deviennent des signets.
- Signet : la page est lue par le serveur, qui refuse toute adresse interne (NAS, réseau local), y compris après redirection ou via le DNS. Pas d'image d'aperçu : elle viendrait d'un site tiers à chaque lecture.

### Fichiers
- Images : 25 Mo. Autres fichiers et vidéos : 200 Mo. Seules les images et les vidéos s'affichent dans le navigateur ; le reste est toujours téléchargé (HTML et SVG peuvent contenir du script).

### Recherche
- `GET /search` : tous les mots, par préfixe, sans accents, titres d'abord, sans la corbeille. Les correspondances sont entourées de U+0001 et U+0002, donc aucun HTML à interpréter.

### Import et export
- L'export part du document ouvert (pas de retard d'enregistrement). Sans fichier joint : `.md` ou `.json`. Avec : un ZIP contenant le texte et `files/`.
- L'import est converti dans le navigateur (qui a un DOM), puis vérifié par le serveur contre le schéma, avec de nouveaux ids et sans lien dangereux.

### Compléments des maquettes
- Titres repliables : état personnel, gardé dans le navigateur (`folio:folds:<page>`). Rien n'est écrit dans le document, donc replier ne change rien pour les autres. Le curseur n'entre jamais dans du texte caché : la section se déplie.
- Source de citation : attribut du bloc, pas un nœud enfant (deux ajouts simultanés rendraient la citation invalide, et Yjs l'effacerait). En Markdown : dernier paragraphe de la citation, après « — ».
- Déplacer un bloc : il est d'abord ajouté à l'autre page, et retiré d'ici seulement quand le serveur l'a reçu. En cas d'échec, ou s'il est modifié pendant ce temps, il reste. Ctrl Z ne le retire pas de l'autre page.
- Dépôt à droite d'un bloc : crée une rangée de colonnes, ou une colonne de plus (5 au maximum). Une rangée réduite à une colonne redevient des blocs simples, par une modification locale uniquement.
- Favoris : table `favorites`, personnelle et par équipe, avec clés composites vers le membre et la page.
- Dépendance directe ajoutée : `@tiptap/extension-blockquote` (MIT, déjà incluse dans StarterKit).

## Étape 3

### Modèle
- Champs, vues, filtres et tris sont décrits et validés par `@folio/db/model` : du code pur, partagé par le serveur, l'interface et plus tard le MCP. Filtrer et trier se fait sur les lignes déjà chargées (5 000 au maximum par base).
- Le premier champ est le titre de la ligne : toujours un texte, jamais supprimé. Une valeur vide n'a pas de clé dans `values`.
- Un champ relation stocke des `pages.id`. Le serveur refuse (404) une page d'une autre équipe. Une page à la corbeille disparaît de l'affichage et revient avec sa restauration.
- Changer le type d'un champ convertit ce qui peut l'être ; le reste est vidé.
- Ajouté le 02/12/2026, à la demande de Maxence :
  - **Plusieurs lignes** : une option des champs texte (`multiline`), pas un type à part. Les filtres et les conversions restent ceux du texte. Dans le tableau, le texte s'affiche sur toutes ses lignes ; Maj+Entrée y ajoute une ligne, Entrée valide. Le titre reste sur une ligne. La fiche d'une ligne gardait déjà une zone de plusieurs lignes pour tous les textes : inchangé.
  - **Fichiers** et **Images** : deux types, qui stockent des `files.id` (20 au plus). Le serveur refuse (404) un fichier d'une autre équipe, ou pas encore envoyé ; un champ Images refuse ce qui n'est pas une image. Ils passent l'un dans l'autre sans perte ; vers un autre type, ils sont vidés. Filtres : vide ou non vide. Ils ne sont pas dans la recherche.
  - Les fichiers sont envoyés sur la page de la base. Retirer un fichier d'une cellule ne l'efface pas : comme pour une image retirée d'une page, il part avec la suppression définitive de la page. Si la base vit ailleurs à ce moment-là, la page qui l'affiche garde les fichiers que ses lignes montrent.

### Écritures
- Les bases ne sont pas dans Yjs : elles passent par l'API, cellule par cellule (`values || patch`). Deux personnes peuvent modifier deux cellules d'une même ligne.
- Les options d'une sélection ne disparaissent que si on le demande (`removedOptions`) : une autre personne a pu en ajouter une entre-temps.
- Les ids sont créés par le navigateur et chaque requête peut être envoyée deux fois. Sans réseau, les changements attendent en ordre et repartent ; fermer l'onglet affiche un avertissement.
- Les autres onglets sont prévenus par un message `database-changed:<id>` relayé sur le document de la page hôte, et rechargent la base.

### Page hôte
- Une base suit sa page à la corbeille (lecture seule). Si une page vivante l'affiche aussi, elle lui est rattachée, à la mise en corbeille comme à la suppression définitive.
- Supprimer le bloc ne supprime pas la base : elle reste accessible par « /vue ». La suppression se fait dans le menu de la base, avec confirmation.
- La vue affichée est un choix personnel (navigateur) ; filtres, tris, largeurs et champs masqués sont communs.

### Export
- Markdown : le bloc devient un tableau ; les fichiers des champs Fichiers et Images sont dans le ZIP, et la cellule donne leur chemin. JSON : les bases affichées sont jointes en entier. CSV : les lignes de la vue, telles que filtrées et triées. Les nombres et les dates gardent une forme neutre (`1200.5`, `2026-12-12`).

## Étape 4

### Liens publics
- Le slug fait 130 bits aléatoires et ne contient pas le titre (contrairement à l'exemple de la maquette) : le lien d'une page protégée ne dit rien d'elle.
- Le visiteur n'a pas d'équipe. Une politique RLS de lecture, limitée au slug présenté (`app.share_slug`), trouve le partage ; tout le reste passe ensuite par `withTeam`. Rien ne peut être listé.
- Un seul lien actif par page. « Publier » désactivé garde le lien ; « Révoquer » l'abandonne pour toujours.
- Inconnu, désactivé, révoqué, expiré, page à la corbeille : la même 404, avec `noindex`, même pour un lien protégé. Une page restaurée redevient publique avec son lien.
- Le propriétaire et les administrateurs gèrent les liens (403 sinon). Les autres membres voient qu'une page est publique.

### Ce que reçoit le visiteur
- `publicDocument` (packages/editor) recopie le document depuis une liste blanche de nœuds, de marques et d'attributs : ce qui n'y est pas ne sort pas. Les ids de personnes, les images externes et les liens dangereux sont retirés ; une page non visible devient « Page privée », sans titre ni id.
- Une base n'est visible que si sa page hôte l'est. Seule sa première vue sort : ni champs masqués, ni lignes filtrées, ni options inutilisées.
- Un fichier n'est servi que si la page publique l'affiche, par une URL signée de 5 minutes (1 heure pour une vidéo).
- La page est rendue par le serveur, sans charger l'éditeur, et n'appelle aucune route de l'équipe.
- Fichiers et images d'une base : seulement ceux de la première vue (champs affichés, lignes filtrées), par une adresse signée courte, comme les images de la page.

### Mot de passe
- argon2 ; 10 essais par visiteur et 300 au total par quart d'heure. Le cookie (30 jours, HttpOnly) est signé avec `NUXT_APP_SECRET` et dépend du mot de passe : le changer verrouille la page pour tous.
- Le titre de la page et le nom de l'auteur s'affichent avant le mot de passe, comme sur la maquette.

## Étape 5

### Accès
- `/mcp` est sans session : chaque requête porte son jeton, qui fixe l'équipe. Un cookie ne suffit jamais. Le rôle du membre est relu à chaque appel : retiré de l'équipe ou devenu invité, son jeton ne marche plus.
- Seul le SHA-256 du jeton est stocké (256 bits aléatoires). Comme pour les liens publics, une politique RLS ne laisse lire que le jeton présenté.
- Un jeton est en lecture, ou en lecture et écriture ; les outils d'écriture n'existent pas pour le premier. Le propriétaire et les administrateurs gèrent les jetons.
- Un id d'une autre équipe, inconnu ou à la corbeille : la même réponse, « Not found. »

### Connexion par OAuth (validé par Maxence le 01/12/2026, en plus du jeton prévu)
- Coller l'adresse `/mcp` dans Claude suffit : Folio est son propre serveur OAuth 2.1 (métadonnées RFC 9728 et 8414, enregistrement RFC 7591, PKCE S256 obligatoire, RFC 9207, révocation RFC 7009). Aucun service externe, aucune dépendance.
- La personne choisit l'équipe et les droits sur l'écran de consentement ; le programme ne choisit jamais. Lecture seule par défaut.
- Ouvert aux membres, chacun pour son compte : ils ne voient et n'arrêtent que leurs connexions. Le propriétaire et les administrateurs voient et arrêtent toutes celles de l'équipe, et restent seuls à gérer les jetons.
- L'enregistrement d'un programme ne stocke rien : son identifiant contient ce qu'il a déclaré, signé. Changer `NUXT_APP_SECRET` oblige donc à reconnecter les programmes.
- N'importe qui peut se déclarer « Claude » : seuls les sites de `MCP_OAUTH_HOSTS` (claude.ai et claude.com par défaut) et l'ordinateur de la personne peuvent recevoir un code.
- Code : 5 minutes, une fois. Accès : 1 heure. Renouvellement : 60 jours glissants, à usage unique ; présenté à nouveau après 30 secondes, il met fin à la connexion (vol possible). Seuls les SHA-256 sont stockés.
- Le rôle est relu à chaque appel et à chaque renouvellement. Quitter l'équipe supprime la connexion (clé étrangère).
- L'adresse annoncée vient de `APP_ORIGIN`, jamais de l'en-tête `Host` quand elle est connue.

### Écritures
- Les outils ouvrent la page comme un onglet, par le serveur collab (`COLLAB_INTERNAL_URL` dans Docker), et répondent quand il a tout reçu. Les onglets ouverts suivent, et ce qu'on y tape au même moment est gardé. Si le serveur collab ne répond pas, rien n'est changé ; la lecture se rabat sur la base.
- `update_page` garde l'id des blocs inchangés, et de ceux que précède leur commentaire `<!-- id: … -->`. Couleurs et icônes, que le Markdown ne sait pas dire, sont conservées.
- Un bloc qui ne tient pas à sa place est refusé avec une explication : ProseMirror n'a jamais le droit de déplacer autre chose.
- Colonnes : la syntaxe est dans la description des outils. Mal écrites, elles sont refusées avec la bonne forme, au lieu de laisser des commentaires dans la page ; de même au-delà de 5 ou en dessous de 2, sauf pour une rangée que la page a déjà.
- Code en ligne avec une autre mise en forme (``**`code`**``), que le schéma n'admet pas : le code est gardé seul, ou le lien s'il y en a un. Vaut aussi pour l'import et le collage.
- `upsert_rows` écrit toutes les lignes, ou aucune. Les options inconnues sont refusées, sauf `create_options`.
- Champs Fichiers et Images : `upsert_rows` prend des `file_id` envoyés sur la page de la base, par `create_upload` ou par `add_file` avec `in_page: false` (le fichier est stocké sans bloc dans la page). Un fichier d'une autre page est refusé, pour qu'il reste avec la base.
- `create_database` crée la base (première colonne texte, une vue tableau nommée dans la langue de la personne), puis place son bloc par le document Yjs. Les deux ne sont pas dans la même transaction : la base d'abord, pour que les onglets la trouvent ; si le bloc ne peut pas être placé, elle est retirée, sauf si quelqu'un y a déjà écrit. Si la connexion se coupe juste après l'envoi, un bloc peut rester sans sa base.
- `update_database` renomme, ajoute et modifie des champs, tout ou rien, et ne supprime rien. Sont refusés : un changement de type qui perdrait une valeur ou une liste d'options, ou qui toucherait un champ filtré par une vue (le filtre décide aussi de ce qu'une page publique montre).
- Fichiers (demandé par Maxence le 01/12/2026) : `add_file` prend une adresse web publique (25 Mo), des données en base64 (2,5 Mo, limite d'une requête) ou un fichier envoyé droit vers S3 par une URL signée (`create_upload`, 200 Mo, 25 Mo pour une image). Dans les deux premiers cas c'est `web` qui écrit dans S3, par l'API S3 : un programme n'est pas un navigateur.
- Une adresse interne est refusée comme pour les signets, avec la même réponse qu'une adresse illisible. Le type d'une image vient de ses octets, jamais de son nom ; une image invalide n'est ni stockée ni envoyée au programme.
- `get_file` montre les images (3 Mo) et les textes (100 Ko) ; le reste se télécharge par une URL signée de 5 minutes. Un fichier que seules des pages à la corbeille affichent est « Not found. »
- Retirer le bloc ne supprime pas le fichier, comme dans l'éditeur : il part avec sa page. Si le bloc ne peut pas être placé, le fichier reste stocké et son id est donné pour recommencer. Pas prévu : couverture de page, suppression d'un fichier.
- Le Markdown est lu sans DOM : les couleurs en ligne sont reconnues, tout autre HTML reste du texte (limite de l'étape 1 levée).

### Recherche dans les lignes
- `database_rows.search_text` est tenu par le dépôt (textes, nombres, dates, noms d'options) et indexé comme les pages. Les pages liées n'y sont pas : elles se trouvent elles-mêmes.

### Dépendance
- `@modelcontextprotocol/sdk` (MIT), déjà dans la stack ; transport « web standard », sans Express.

## Historique des versions (avant l'étape 6, validé par Maxence le 02/12/2026)

- Table `page_versions` : le contenu en JSON (lisible, exportable), le titre, l'empreinte du contenu, le type et les auteurs. Isolée par équipe (RLS), supprimée avec la page.
- Les versions sont prises par le serveur collab, par où passent tous les changements : onglets, MCP, restaurations. Un échec n'empêche jamais d'enregistrer la page.
  - après une pause de 10 minutes : la page telle qu'elle était avant la pause, à l'heure où elle l'était ;
  - toutes les 30 minutes pendant une longue session ;
  - avant et après chaque écriture d'un programme (MCP, restauration, plus tard l'IA). Le programme le signale dans le jeton collab signé par `web` (`agent`), qu'un navigateur ne peut pas obtenir ;
  - jamais deux fois de suite le même contenu ; pas de version « avant » d'une page vide.
- Auteurs : les personnes qui ont écrit depuis la version précédente, avec leur nom d'alors, et « via MCP » pour un programme. Tenu en mémoire par le serveur collab : un redémarrage peut en perdre.
- Conservation : tout pendant 7 jours, puis la dernière de chaque jour jusqu'à 3 mois, puis la dernière de chaque mois.
- Restaurer passe par le serveur collab comme le MCP : les onglets suivent, la page d'avant est gardée (« Avant une modification ») et la restauration aussi (« Version restaurée »). Le titre revient avec le contenu.
- Pas d'historique pour les lignes des bases, la couverture, l'icône et la couleur. Une base dans une version s'affiche sans ses lignes.
- Un fichier qu'une version montre n'est pas effacé quand sa page l'est définitivement : il passe à la page de la version.

## Étape 6 : choix validés par Maxence le 02/12/2026

- **Modèle de l'IA intégrée** : Claude Opus 5.5 (`claude-opus-5-5`) par défaut, via le SDK `ai` et `@ai-sdk/anthropic`. La clé (`ANTHROPIC_API_KEY`) et le modèle (`AI_MODEL`) sont des variables d'environnement, jamais envoyées au navigateur.
- **Embeddings locaux** : `intfloat/multilingual-e5-small` (MIT, 118 M de paramètres, 384 dimensions, bon en français), version ONNX quantifiée, calculés dans le conteneur `web` par `@huggingface/transformers` (Apache-2.0) et `onnxruntime-node` (MIT). Aucun service externe pour la recherche sémantique. Écarté : Qwen3-Embedding-0.6B (meilleur, mais environ 4 fois plus de mémoire et 5 fois plus lent sur le NAS).
- **pgvector** : l'image Postgres devient `pgvector/pgvector:pg17` (même Postgres, extension `vector` en plus, licence PostgreSQL). Les données sont conservées.
- **À surveiller** : `@huggingface/transformers` dépend de `sharp`, dont les binaires libvips sont sous LGPL-3.0. Essayer de l'exclure ; sinon, le signaler avant de l'ajouter.

### Bloc IA et actions sur la sélection (parties 1 à 3)

- Le panneau IA n'est pas un nœud du document : il flotte sous la ligne visée. Rien n'entre dans le document Yjs avant « Accepter » ou « Insérer en dessous », donc les autres onglets, l'export et le MCP ne voient jamais un texte en attente.
- La réponse arrive en Markdown et passe par le même convertisseur que l'import (`markdownToJson`, puis `importedContent` : schéma vérifié, ids neufs, liens sûrs).
- Le navigateur envoie la page en Markdown comme contexte : c'est ce que la personne voit déjà. Le serveur ne lit rien d'autre ; la recherche dans l'équipe viendra avec l'assistant latéral.
- Avant d'insérer, le navigateur demande au serveur de garder la page dans l'historique (`versions/checkpoint`, connexion collab marquée `ai`) : la version « Avant une modification » permet de revenir en arrière, en plus de Ctrl Z.
- Effort `low` par défaut : ce sont des textes courts, la vitesse compte. `AI_EFFORT` le change.
- Versions du SDK choisies publiées depuis plus d'un jour (`ai` 7.0.185, `@ai-sdk/anthropic` 4.0.112), pour respecter le délai minimal de pnpm sans exception.
- L'entrée « Demander à l'IA » est en fin de menu « / » : « + » puis Entrée crée toujours un paragraphe. Espace sur une ligne vide de premier niveau ouvre l'IA, comme indiqué dans la maquette du menu du bloc.

### Recherche sémantique (partie 4, plan validé par Maxence le 03/12/2026)

- **Image Postgres** : `pgvector/pgvector:pg17-trixie`, et non `pg17` (Debian bookworm, glibc 2.36) : `postgres:17` repose sur trixie (glibc 2.41) et la base trie le texte avec la locale glibc. Changer de glibc peut fausser les index sur du texte. Même Postgres 17.12, même volume.
- **`sharp`** : remplacé par `stubs/sharp`, une fonction qui refuse de traiter une image (override pnpm `file:`). `@huggingface/transformers` l'importe au chargement et exige qu'il existe, mais ne l'appelle que pour des images. Aucun binaire libvips (LGPL-3.0) n'est installé ni livré.
- **Table `page_chunks`** (migration 0011) : passages d'environ 1 000 caractères (lignes entières, titre de la page en tête de chaque passage calculé), leur embedding `vector(384)`, l'empreinte du titre et du texte d'où ils viennent (`page_source_hash`, md5) et le modèle. RLS comme les autres tables, supprimée avec la page. Donnée dérivée : se recalcule seule si on la vide.
- **Recherche exacte**, sans index vectoriel : un index approché (HNSW) chercherait dans toutes les équipes avant le filtre RLS et pourrait perdre des résultats. Quelques millisecondes pour quelques milliers de passages ; à revoir au-delà de 100 000.
- **Indexation** : une tâche de fond dans `web`, toutes les 30 secondes (`SEMANTIC_INDEX_INTERVAL_MS`). Les pages sont aussi écrites par le serveur collab : plutôt que d'écouter les changements, elle compare les empreintes en base.
  - Hors requête, il faut savoir quelles équipes ont du travail : la fonction `teams_with_stale_chunks(model)` (SECURITY DEFINER) ne renvoie que des ids d'équipe. Le calcul se fait ensuite équipe par équipe, sous RLS. Ajoutée à la migration présentée, faute d'autre moyen de lister les équipes sous RLS.
  - Une page vide garde un passage vide, jamais renvoyé, qui la marque comme faite.
  - 100 pages par équipe et par passage au plus, pour ne pas en bloquer une autre.
- **Modèle** : `Xenova/multilingual-e5-small` (export ONNX de `intfloat/multilingual-e5-small`, MIT), quantifié q8 (118 Mo ; mêmes classements que la version complète à l'essai), révision épinglée. Préfixes `passage:` et `query:` comme à l'entraînement. Deux fils de calcul, pour laisser respirer le NAS.
  - Copié dans l'image Docker à la construction (`scripts/fetch-embedding-model.ts`) : rien n'est téléchargé sur le NAS. Seul l'ONNX Runtime de la plateforme de l'image est gardé (25 Mo au lieu de 156).
  - Mémoire mesurée sous Linux : environ 400 Mo de plus pour `web` pendant que le modèle sert (l'estimation de 200 Mo était trop basse). Il est libéré après 10 minutes sans usage et se recharge en moins d'une seconde. `SEMANTIC_SEARCH=off` désactive tout.
- **Seuils** : les similarités de e5 tiennent dans une bande étroite (environ 0,75 à 0,9). Ctrl K ne garde que les pages au-dessus de 0,8 et à moins de 0,03 de la meilleure, 5 au plus, absentes des résultats par mots. Le MCP renvoie les pages au-dessus de 0,8 avec leur score et le passage trouvé, et laisse le modèle juger.
- **Hors partie 4** : les lignes des bases de données (recherche plein texte seulement), la pondération commune mots et sens. L'assistant latéral (partie 5) cherchera ses sources par `similarPages`.

### Assistant latéral (partie 5)

- **Recherche puis réponse**, sans appels d'outils : à chaque question, le serveur rassemble les sources, puis les donne au modèle avec la conversation. Une seule requête au modèle, rapide et prévisible ; le modèle ne lit que ce que le serveur a choisi dans l'équipe. Une recherche en plusieurs tours (le modèle demande lui-même d'autres pages) pourra venir si les réponses manquent de sources.
- **Sources**, numérotées, toutes de l'équipe et hors corbeille :
  1. la page ouverte, si la personne la garde (12 000 caractères au plus), lue en base par le serveur ; le navigateur n'envoie que son id ;
  2. jusqu'à 6 pages proches par le sens, par leurs 3 passages les plus proches, remis dans l'ordre de la page (seuil 0,8) ;
  3. jusqu'à 3 pages qui contiennent les mots de la question, par leur début (3 000 caractères).
  Une question de suite (« et en 2025 ? ») est cherchée avec la question précédente.
- **Citations** : le modèle cite [1], [2]. La réponse arrive après une première ligne JSON qui liste les sources ; le navigateur fait de chaque [n] une mention de la page citée et liste les sources citées sous la réponse. Le Markdown de la réponse passe par le même filtre que les pages publiques.
- **Conversation** gardée dans l'onglet, une par équipe, perdue au rechargement : rien en base, donc pas de migration. Les 12 derniers échanges partent avec chaque question. À revoir si l'on veut retrouver ses conversations.
- Le modèle et l'effort sont ceux de l'IA intégrée (`AI_MODEL`, `AI_EFFORT`). Mêmes limites de débit que le bloc IA.
- Panneau à droite, à côté de la page (plein écran sur mobile), ouvert par la barre latérale ou Ctrl J (Cmd J sur Mac).

## Import Airtable

- Le script lit l’API Airtable et écrit avec les dépôts PostgreSQL et le client S3 de Folio. Le jeton Folio fixe l’équipe cible. L’import à blanc se limite à Airtable et lit le schéma et les enregistrements.
- Les identifiants de destination sont dérivés de l’équipe et des identifiants Airtable. La reprise réutilise les pages, les tables et les fichiers existants. L’écriture des lignes et de leurs relations forme une transaction unique qui ajoute les lignes manquantes.
- Les champs de relation et les lookups directs sont conservés quand le modèle Folio les représente. Les autres calculs sont importés comme valeurs figées. Les vues sont inventoriées dans le rapport et chaque table reçoit une vue Tableau Folio.
