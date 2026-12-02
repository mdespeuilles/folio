# Point d'avancement

Dernière mise à jour : 02/12/2026. Les règles et la feuille de route sont dans [CLAUDE.md](../CLAUDE.md), les choix dans [decisions.md](decisions.md).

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

Dernière migration : `0009_oauth`. Dernière vérification complète, le 02/12/2026 avec les champs Fichiers, Images et texte sur plusieurs lignes : lint, types, 299 tests Vitest, 70 parcours Playwright (sur macOS).

## Étape 5 : ce qui reste à valider

Fait sur le NAS, avec le vrai connecteur Claude (OAuth, par l'adresse seule, à travers Cloudflare) :
- [x] connexion, choix de l'équipe, lecture et écriture ;
- [x] lister les pages et les bases, lire une page ;
- [x] `insert_blocks` : blocs ajoutés puis relus.

À faire :
- [ ] confirmer que les blocs apparaissent en direct dans un onglet ouvert ;
- [ ] créer et modifier une base (`create_database`, `update_database`) ;
- [ ] fichiers : ajouter une image par son adresse, joindre un fichier, relire une image ;
- [ ] lignes d'une base (`query_database`, `upsert_rows`) ;
- [ ] `create_page`, `update_page`, `update_block`, `delete_block` ;
- [ ] « Déconnecter » dans « Accès MCP » : l'accès tombe aussitôt ;
- [ ] connexion depuis Claude Code, et par un jeton.

## Vient d'être fait

`create_database` et `update_database`, puis `list_files`, `get_file`, `add_file` et `create_upload` (01/12/2026), pas encore installés sur le NAS. Choix dans [decisions.md](decisions.md). Aucune migration, aucune dépendance. Pas prévu : renommer une option, gérer les vues, la couverture d'une page, supprimer.

Puis, le 02/12/2026, à la demande de Maxence : dans les bases, l'option « Plusieurs lignes » des champs texte, et les champs Fichiers et Images (interface, page publique, export, MCP). Aucune migration, aucune dépendance. Pas encore relu par Maxence.

À faire ensuite : publier, mettre le NAS à jour, reconnecter Claude pour qu'il voie les nouveaux outils, puis reprendre la validation ci-dessus avec une base.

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
