#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${ONMINT_BACKUP_DIR:-/var/backups/onmint}"
RETENTION_DAYS="${ONMINT_BACKUP_RETENTION_DAYS:-14}"
ENV_FILE="${PROJECT_ROOT}/.env.local"

if [[ ! -r "$ENV_FILE" ]]; then
  echo "Cannot read $ENV_FILE" >&2
  exit 1
fi

DATABASE_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '"'"'")"

if [[ -z "$DATABASE_URL" ]]; then
  echo "DATABASE_URL missing from $ENV_FILE" >&2
  exit 1
fi

# pg_dump rejects Prisma-specific query params like ?schema=public — strip them.
PG_URL="${DATABASE_URL%%\?*}"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${BACKUP_DIR}/sproutfolders-${TIMESTAMP}.sql.gz"

umask 077
/usr/bin/pg_dump "$PG_URL" --no-owner --no-privileges --format=plain \
  | /usr/bin/gzip -9 > "$OUT"

SIZE_BYTES="$(stat -c%s "$OUT")"

if (( SIZE_BYTES < 1024 )); then
  echo "Backup suspiciously small (${SIZE_BYTES} bytes): $OUT" >&2
  exit 2
fi

# Retention prune — mtime in days strictly greater than RETENTION_DAYS
/usr/bin/find "$BACKUP_DIR" -type f -name 'sproutfolders-*.sql.gz' -mtime "+${RETENTION_DAYS}" -delete

echo "[onmint-backup] $(date -u -Is) wrote ${OUT} (${SIZE_BYTES} bytes)"
