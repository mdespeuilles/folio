# Point d'avancement

Dernière mise à jour : 01/12/2026. Les règles et la feuille de route sont dans [CLAUDE.md](../CLAUDE.md), les choix dans [decisions.md](decisions.md).

## Où en est-on

| Étape | État |
|---|---|
| 1. Socle et éditeur | Validée |
| 2. Reste des blocs | Validée |
| 3. Bases de données | Validée |
| 4. Pages publiques | Validée |
| 5. MCP | Développée et installée sur le NAS, **validation en cours** |
| 6. IA intégrée | Pas commencée (attend la validation de l'étape 5) |
| 7. Équipes ouvertes | Pas commencée |
| 8. Desktop | Pas commencée |

Dernière migration : `0009_oauth`. Dernière vérification complète, sur `b024a40` : lint, types, 275 tests Vitest, 69 parcours Playwright.

## Étape 5 : ce qui reste à valider

Fait sur le NAS, avec le vrai connecteur Claude (OAuth, par l'adresse seule, à travers Cloudflare) :
- [x] connexion, choix de l'équipe, lecture et écriture ;
- [x] lister les pages et les bases, lire une page ;
- [x] `insert_blocks` : blocs ajoutés puis relus.

À faire :
- [ ] confirmer que les blocs apparaissent en direct dans un onglet ouvert ;
- [ ] lignes d'une base (`query_database`, `upsert_rows`) ;
- [ ] `create_page`, `update_page`, `update_block`, `delete_block` ;
- [ ] « Déconnecter » dans « Accès MCP » : l'accès tombe aussitôt ;
- [ ] connexion depuis Claude Code, et par un jeton.

## À reprendre en premier

Créer une base par le MCP est impossible aujourd'hui : la liste d'outils du cahier des charges ne le prévoit pas. Proposé le 01/12/2026, à confirmer avant de commencer :
- **`create_database`** : dans une page, avec ses champs typés et une vue tableau ; insère le bloc dans la page par le document Yjs. Le document et la base ne sont pas dans la même transaction : ne pas laisser de base sans bloc si l'insertion échoue.
- **`update_database`** : renommer, ajouter ou modifier un champ. Aucune suppression de champ ni de base.

Ni migration ni dépendance prévues. Tests d'isolation obligatoires pour les deux outils.

Ensuite, reprendre la validation ci-dessus avec une base.

## Questions ouvertes

- **Historique des versions des pages** : dans aucune étape. Recommandé avant l'étape 6, puisque des programmes peuvent écrire. Demande une migration.
- **Étape 6** : clé API Anthropic et modèle (dans `.env`) ; recherche sémantique : image Postgres avec pgvector, fournisseur d'embeddings à choisir, migration à présenter.
- **Licence du dépôt** : aucune pour le moment (décision du 01/12/2026). Le dépôt est public.

## Limites connues

- Le MCP ne supprime ni ne déplace de page, ne supprime pas de ligne, ne gère pas les fichiers.
- Cloudflare gratuit refuse les envois de plus de 100 Mo, alors que Folio accepte 200 Mo.
- `docker/update.sh` sauvegarde la base, pas les images et fichiers (volume `s3`). Aucune sauvegarde périodique.
- OAuth : seul Claude est autorisé par défaut (`MCP_OAUTH_HOSTS`) ; aucun autre programme en ligne n'a été essayé.

## Publier

Commits locaux, `git push` après accord, puis `docker/update.sh` sur le NAS (voir le [README](../README.md)).
