# Point d'avancement

Dernière mise à jour : 02/12/2026 (étape 6 commencée). Les règles et la feuille de route sont dans [CLAUDE.md](../CLAUDE.md), les choix dans [decisions.md](decisions.md).

## Où en est-on

| Étape | État |
|---|---|
| 1. Socle et éditeur | Validée |
| 2. Reste des blocs | Validée |
| 3. Bases de données | Validée |
| 4. Pages publiques | Validée |
| 5. MCP | Validée (02/12/2026) |
| 6. IA intégrée | **En cours** : parties 1 à 3 faites, à relire par Maxence |
| 7. Équipes ouvertes | Pas commencée |
| 8. Desktop | Pas commencée |

Dernière migration : `0010_page_versions`. Dernière vérification complète, le 02/12/2026 avec les champs Fichiers, Images et texte sur plusieurs lignes : lint, types, 299 tests Vitest, 70 parcours Playwright (sur macOS).

## Étape 5 : validation

Validée par Maxence le 02/12/2026, sur le NAS, avec le vrai connecteur Claude (OAuth par l'adresse seule, à travers Cloudflare) :
- connexion, choix de l'équipe, lecture et écriture ;
- les 16 outils, dont `create_database`, `update_database`, `add_file` (image dans la page et dans un champ Images), `get_file` et `list_files` ;
- tout est apparu en direct dans l'onglet ouvert, sans recharger.

Non essayés à la main, couverts par les tests automatiques : « Déconnecter » dans « Accès MCP », la connexion depuis Claude Code, le jeton manuel.

## Étape 6 : où en est-on

Découpage validé le 02/12/2026, une vérification par Maxence entre les parties :
1. **Socle IA** : fait. `ANTHROPIC_API_KEY`, `AI_MODEL`, `AI_EFFORT` ; route `POST /api/t/:team/ai/complete` en streaming, isolée par équipe ; sans clé, l'IA est masquée.
2. **Bloc IA** : fait. « / » puis « Demander à l'IA », ou Espace sur une ligne vide ; aperçu en direct ; Accepter, Insérer en dessous, Réessayer, Annuler ; version « avant » gardée dans l'historique.
3. **Actions sur la sélection** : fait. « Demander à l'IA » dans la barre de mise en forme : améliorer, corriger, raccourcir, développer, simplifier, résumer, traduire, continuer, ou consigne libre.
4. **Recherche sémantique** : faite et **validée** le 03/12/2026 sur le NAS. Migration `0011_page_chunks` (pgvector, passages des pages avec leur embedding, isolés par RLS) ; image `pgvector/pgvector:pg17-trixie` ; calcul en tâche de fond dans `web` ; « Proches par le sens » dans Ctrl K et `similar` dans `search_pages`.
5. **Assistant latéral** : fait, **à vérifier par Maxence**. Bouton « Assistant » de la barre latérale ou Ctrl J ; questions sur les pages de l'équipe, réponses en streaming qui citent leurs sources (liens vers les pages) ; la page ouverte est lue en premier (désactivable). Conversation gardée dans l'onglet, rien en base. Pas de migration ni de dépendance.

Tests : un faux serveur Anthropic (`tests/support/fake-anthropic.ts`) répond dans les piles de test ; elles n'appellent jamais la vraie API, même si `.env` contient une clé. De même, les piles de test calculent de faux embeddings (`SEMANTIC_SEARCH=fake` : mots hachés) ; un seul test unitaire charge le vrai modèle (`apps/web/test/embeddings.test.ts`, téléchargé une fois dans `.cache/models`). La vraie clé est en place sur le NAS (02/12/2026) ; pas encore essayé avec elle.

## À reprendre en premier

Décidé le 02/12/2026 :
1. **Historique des versions des pages** : fait et **validé** le 02/12/2026 sur le NAS (menu « ⋯ » de la page, « Historique des versions » ; écriture par le MCP puis restauration).
2. **IA** : clé API Anthropic dans `.env` et `docker/.env` ; modèle par défaut **Claude Opus 5.5** (`claude-opus-5-5`), changeable par `AI_MODEL` (validé le 02/12/2026).
3. **Recherche sémantique** : embeddings calculés **sur le NAS** par un petit modèle local (aucun service externe), rangés avec pgvector (image Postgres à changer, données conservées). Validé le 02/12/2026 : modèle **multilingual-e5-small** (MIT, 384 dimensions) via `@huggingface/transformers` (Apache-2.0) et `onnxruntime-node` (MIT) ; image `pgvector/pgvector:pg17-trixie` (licence PostgreSQL). `sharp` (libvips sous LGPL-3.0) est remplacé par un module vide : aucun binaire LGPL n'est installé. Partie 4 de l'étape 6, faite le 03/12/2026.

Ensuite, l'étape 6 (IA intégrée).

## Questions ouvertes

- **Licence du dépôt** : aucune pour le moment (décision du 01/12/2026). Le dépôt est public.

## Limites connues

- Le MCP ne supprime ni ne déplace de page, ne supprime ni ligne, ni champ, ni base, ni fichier.
- Cloudflare gratuit refuse les envois de plus de 100 Mo, alors que Folio accepte 200 Mo.
- `docker/update.sh` sauvegarde la base, pas les images et fichiers (volume `s3`). Aucune sauvegarde périodique.
- OAuth : seul Claude est autorisé par défaut (`MCP_OAUTH_HOSTS`) ; aucun autre programme en ligne n'a été essayé.

## Publier

Commits locaux, `git push` après accord, puis `docker/update.sh` sur le NAS (voir le [README](../README.md)).
