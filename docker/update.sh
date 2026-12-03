#!/usr/bin/env bash
# Updates a NAS installation: docker/update.sh [branch, tag or commit] (default: main)
# The running version is only replaced once the backup and the build have succeeded.
set -euo pipefail

PATH="$PATH:/usr/local/bin"
REPO=mdespeuilles/folio
BACKUP_DIR="${FOLIO_BACKUP_DIR:-$HOME/folio-backups}"

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nERREUR : %s\n' "$*" >&2; exit 1; }
compose() { docker compose --env-file docker/.env -f docker/compose.yml "$@"; }
health() {
  local id
  id="$(compose ps -q "$1" < /dev/null)"
  [ -n "$id" ] && docker inspect -f '{{.State.Health.Status}}' "$id" 2> /dev/null || echo absent
}

# Bash reads scripts as it goes and this file replaces itself: everything is parsed before it starts.
main() {
  cd "$(dirname "${BASH_SOURCE[0]}")/.."
  local ref="${1:-main}" sha='' url tmp src dump entry service state tries

  [ -f docker/.env ] || die "docker/.env est introuvable."
  [ ! -e .git ] || die "ce dossier est un dépôt Git, pas une installation : rien n'a été fait."
  [ -z "$(find . \( -path ./docker/.env -o -path ./@eaDir \) -prune -o ! -writable -print -quit)" ] \
    || die "certains fichiers ne vous appartiennent pas : sudo chown -R \"\$(id -un):\$(id -gn)\" \"$PWD\""

  if [ -n "${FOLIO_ARCHIVE_URL:-}" ]; then
    url="$FOLIO_ARCHIVE_URL"
  else
    sha="$(curl -fsSL -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$REPO/commits/$ref")" \
      || die "version « $ref » introuvable sur GitHub."
    if [ "$sha" = "$(cat docker/.version 2> /dev/null || true)" ]; then
      echo "Déjà à jour ($sha)."
      return
    fi
    url="https://github.com/$REPO/archive/$sha.tar.gz"
  fi

  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064
  trap "rm -rf '$tmp'" EXIT
  src="$tmp/src"
  mkdir "$src"

  say "Téléchargement ${sha:-$url}"
  curl -fsSL "$url" -o "$tmp/folio.tar.gz" || die "téléchargement impossible."
  tar xzf "$tmp/folio.tar.gz" -C "$src" --strip-components=1 || die "archive illisible."
  for entry in apps packages docker/compose.yml docker/Dockerfile; do
    [ -e "$src/$entry" ] || die "archive incomplète : $entry manque."
  done
  docker compose --env-file docker/.env -f "$src/docker/compose.yml" config -q < /dev/null \
    || die "cette version demande une variable absente de docker/.env (voir ci-dessus)."

  say "Sauvegarde de la base"
  mkdir -p "$BACKUP_DIR"
  dump="$BACKUP_DIR/folio-$(date +%Y-%m-%d-%H%M%S).dump"
  (umask 077; compose exec -T db pg_dump -U folio_owner -Fc folio < /dev/null > "$dump.partial") \
    || { rm -f "$dump.partial"; die "sauvegarde impossible (la base est-elle démarrée ?)."; }
  compose exec -T db pg_restore --list < "$dump.partial" | grep 'TABLE DATA public pages ' > /dev/null \
    || die "sauvegarde illisible : $dump.partial"
  mv "$dump.partial" "$dump"
  echo "$dump ($(du -h "$dump" | cut -f1)) — sans les images et fichiers (volume s3)"

  say "Construction (la version actuelle continue de tourner)"
  docker compose --env-file docker/.env -f "$src/docker/compose.yml" build < /dev/null \
    || die "construction impossible. La version actuelle tourne toujours."
  # Images that are not built here (Postgres, RustFS) are fetched before anything is replaced.
  docker compose --env-file docker/.env -f "$src/docker/compose.yml" pull --ignore-buildable --quiet < /dev/null \
    || die "téléchargement des images impossible. La version actuelle tourne toujours."

  say "Remplacement du code et redémarrage"
  rm -f docker/.version
  for entry in "$src"/* "$src"/.[!.]*; do
    [ -e "$entry" ] || continue
    # docker/ holds .env: its files are replaced one by one.
    [ "$(basename "$entry")" = docker ] || rm -rf "./$(basename "$entry")"
    cp -R "$entry" .
  done
  compose up -d < /dev/null || { compose logs --tail 30 migrate s3-init < /dev/null; failed "$dump"; }

  for service in web collab; do
    state=starting
    tries=0
    while [ "$tries" -lt 60 ]; do
      state="$(health "$service")"
      [ "$state" != healthy ] || break
      tries=$((tries + 1))
      sleep 2
    done
    [ "$state" = healthy ] || { compose logs --tail 30 "$service" < /dev/null; failed "$dump"; }
    echo "$service : $state"
  done

  [ -z "$sha" ] || echo "$sha" > docker/.version
  say "Folio est à jour. Rechargez vos onglets."
}

failed() { die "la nouvelle version n'a pas démarré (journal ci-dessus). Sauvegarde : $1. Retour en arrière : README.md, section NAS."; }

main "$@"; exit
