# Point d'avancement

Dernière mise à jour : 02/12/2026 (étape 5 validée). Les règles et la feuille de route sont dans [CLAUDE.md](../CLAUDE.md), les choix dans [decisions.md](decisions.md).

## Où en est-on

| Étape | État |
|---|---|
| 1. Socle et éditeur | Validée |
| 2. Reste des blocs | Validée |
| 3. Bases de données | Validée |
| 4. Pages publiques | Validée |
| 5. MCP | Validée (02/12/2026) |
| 6. IA intégrée | **Prochaine**, pas commencée |
| 7. Équipes ouvertes | Pas commencée |
| 8. Desktop | Pas commencée |

Dernière migration : `0009_oauth`. Dernière vérification complète, le 02/12/2026 avec les champs Fichiers, Images et texte sur plusieurs lignes : lint, types, 299 tests Vitest, 70 parcours Playwright (sur macOS).

## Étape 5 : validation

Validée par Maxence le 02/12/2026, sur le NAS, avec le vrai connecteur Claude (OAuth par l'adresse seule, à travers Cloudflare) :
- connexion, choix de l'équipe, lecture et écriture ;
- les 16 outils, dont `create_database`, `update_database`, `add_file` (image dans la page et dans un champ Images), `get_file` et `list_files` ;
- tout est apparu en direct dans l'onglet ouvert, sans recharger.

Non essayés à la main, couverts par les tests automatiques : « Déconnecter » dans « Accès MCP », la connexion depuis Claude Code, le jeton manuel.

## À reprendre en premier

L'étape 6 (IA intégrée), sur « go étape 6 ». Avant de commencer, décider :
- l'historique des versions des pages (ci-dessous) ;
- la clé API et le modèle ;
- la recherche sémantique (pgvector, fournisseur d'embeddings).

## Questions ouvertes

- **Historique des versions des pages** : dans aucune étape. Recommandé avant l'étape 6, puisque des programmes peuvent écrire. Demande une migration.
- **Étape 6** : clé API Anthropic et modèle (dans `.env`) ; recherche sémantique : image Postgres avec pgvector, fournisseur d'embeddings à choisir, migration à présenter.
- **Licence du dépôt** : aucune pour le moment (décision du 01/12/2026). Le dépôt est public.

## Limites connues

- Le MCP ne supprime ni ne déplace de page, ne supprime ni ligne, ni champ, ni base, ni fichier.
- Cloudflare gratuit refuse les envois de plus de 100 Mo, alors que Folio accepte 200 Mo.
- `docker/update.sh` sauvegarde la base, pas les images et fichiers (volume `s3`). Aucune sauvegarde périodique.
- OAuth : seul Claude est autorisé par défaut (`MCP_OAUTH_HOSTS`) ; aucun autre programme en ligne n'a été essayé.

## Publier

Commits locaux, `git push` après accord, puis `docker/update.sh` sur le NAS (voir le [README](../README.md)).
