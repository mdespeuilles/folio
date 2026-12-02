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

Dernière migration : `0010_page_versions`. Dernière vérification complète, le 02/12/2026 avec les champs Fichiers, Images et texte sur plusieurs lignes : lint, types, 299 tests Vitest, 70 parcours Playwright (sur macOS).

## Étape 5 : validation

Validée par Maxence le 02/12/2026, sur le NAS, avec le vrai connecteur Claude (OAuth par l'adresse seule, à travers Cloudflare) :
- connexion, choix de l'équipe, lecture et écriture ;
- les 16 outils, dont `create_database`, `update_database`, `add_file` (image dans la page et dans un champ Images), `get_file` et `list_files` ;
- tout est apparu en direct dans l'onglet ouvert, sans recharger.

Non essayés à la main, couverts par les tests automatiques : « Déconnecter » dans « Accès MCP », la connexion depuis Claude Code, le jeton manuel.

## À reprendre en premier

Décidé le 02/12/2026 :
1. **Historique des versions des pages** : fait et **validé** le 02/12/2026 sur le NAS (menu « ⋯ » de la page, « Historique des versions » ; écriture par le MCP puis restauration).
2. **IA** : clé API Anthropic dans `.env` et `docker/.env` ; modèle à proposer d'après la documentation à jour.
3. **Recherche sémantique** : embeddings calculés **sur le NAS** par un petit modèle local (aucun service externe), rangés avec pgvector (image Postgres à changer, données conservées). Dépendance et modèle à faire valider (licence, mémoire, vitesse sur le NAS) avant de les ajouter.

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
