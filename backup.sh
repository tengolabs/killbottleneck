#!/usr/bin/env bash
# Backup / restore of killBottleneck data. Everything (maps, users, uploaded files)
# lives in ./pb_data — this script packs that folder, or restores it from an archive.
#
#   ./backup.sh                 → creates kb-backup-YYYY-MM-DD.tgz (consistent even while the instance runs)
#   ./backup.sh restore FILE    → restores data from the given archive (the previous pb_data is kept as pb_data.old-<time>)
#
# Encryption: export KB_BACKUP_PASSPHRASE and the backup is written as
# kb-backup-YYYY-MM-DD.tgz.gpg (gpg --symmetric, AES256). Keep the passphrase
# outside the repo (env var, password manager) — a lost passphrase means the
# archive cannot be opened by anyone, including you. Restore accepts both plain
# .tgz and .tgz.gpg archives, so older unencrypted backups keep working.
#
# Messages are English so the script works the same for everyone; `obnovit` is kept
# as an alias for `restore` so older Czech instructions keep working.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

if [ "${1:-}" = "restore" ] || [ "${1:-}" = "obnovit" ]; then
  [ -f "${2:-}" ] || { echo "Usage: ./backup.sh restore kb-backup-....tgz[.gpg]"; exit 1; }
  ARCHIVE="$2"
  DECRYPTED=""
  STAGE="pb_data.restore-tmp"
  # whatever happens (refusal, error, Ctrl+C), the unpacked copy and the decrypted plaintext go away
  cleanup_restore() { rm -rf "$STAGE"; [ -z "$DECRYPTED" ] || rm -f "$DECRYPTED"; }
  trap cleanup_restore EXIT
  # Refusing is the safe ending: nothing has been stopped or moved yet.
  refuse() {
    echo "Refusing to restore: $1" >&2
    [ -z "${2:-}" ] || printf '%s\n' "$2" | sed -n '1,5p' >&2
    echo "Live data untouched." >&2
    exit 1
  }
  if [ "${ARCHIVE%.gpg}" != "${ARCHIVE}" ]; then
    DECRYPTED="pb_data.restore-tmp.tgz"
    rm -f "$DECRYPTED"
    echo "Decrypting $ARCHIVE …"
    if [ -n "${KB_BACKUP_PASSPHRASE:-}" ]; then
      # --passphrase-fd keeps the passphrase out of `ps` output, unlike --passphrase
      gpg --batch --yes --passphrase-fd 3 -o "$DECRYPTED" -d "$ARCHIVE" 3<<<"${KB_BACKUP_PASSPHRASE}"
    else
      gpg --yes -o "$DECRYPTED" -d "$ARCHIVE"
    fi
    ARCHIVE="$DECRYPTED"
  fi
  # The live data must never be deleted before the archive has proven itself:
  # a corrupted download or a hand-crafted archive (absolute paths, ..) would
  # otherwise take the running instance's data with it. So: list & check first,
  # unpack next to the live folder, and only then swap the folders.
  echo "Checking archive $2 …"
  LIST=$(tar tzf "$ARCHIVE") || refuse "the archive cannot be read."
  BAD=$(printf '%s\n' "$LIST" | awk '$0 !~ /^pb_data(\/|$)/ || /(^|\/)\.\.(\/|$)/')
  # Symbolic links have no business in a data folder: PocketBase runs as root inside the
  # container and would follow them (storage/<x> -> ../../data.db), so a hand-crafted archive is refused.
  LINKS=$(tar tvzf "$ARCHIVE" | awk '$1 ~ /^[lh]/')
  if [ -n "$BAD" ] || [ -n "$LINKS" ]; then
    refuse "archive contains entries outside pb_data/ or symbolic links:" "$(printf '%s\n' "$BAD" "$LINKS")"
  fi
  rm -rf "$STAGE"; mkdir -m 700 "$STAGE"
  tar xzf "$ARCHIVE" -C "$STAGE" --no-same-owner || refuse "the archive cannot be unpacked."
  [ -d "$STAGE/pb_data" ] || refuse "archive has no pb_data folder."
  # The database must prove itself too, still before the live data is touched. An archive with
  # pb_data/storage only (or an empty database) used to pass and replace the database with nothing;
  # an archive taken by an older version of this script from a running instance can carry a silently
  # broken index (see the backup branch below), and PocketBase would start on it without a word.
  DB="$STAGE/pb_data/data.db"
  if [ ! -f "$DB" ] || [ ! -s "$DB" ]; then
    refuse "the archive has no database (pb_data/data.db is missing or empty)."
  fi
  # sqlite3 comes from the instance image (same one as the snapshot), the live instance keeps running meanwhile.
  IMG=$(docker compose images -q killbottleneck 2>/dev/null | head -n1) || IMG=""
  [ -n "$IMG" ] || IMG=$(docker compose config --images 2>/dev/null | head -n1) || IMG=""
  [ -n "$IMG" ] || refuse "no killBottleneck image to check the database with (run docker compose pull or build first)."
  echo "Checking database integrity …"
  # stderr apart from the result: a docker warning (platform, pull) must not make a sound archive look damaged
  CHECK=$(docker run --rm -v "$PWD/$STAGE/pb_data:/d" "$IMG" sqlite3 /d/data.db "PRAGMA integrity_check;" \
    "SELECT name FROM sqlite_master WHERE type='table' AND name='_collections';" 2>"$STAGE/.check-err") && RC=0 || RC=$?
  if [ "$RC" -ge 125 ]; then
    # docker could not run the check (no image, no sqlite3 in it, daemon trouble): an unchecked database
    # is not restored any more — it could be anything
    refuse "the database check could not run (docker exit code $RC). Nothing was checked, so nothing is restored." "$(tail -n3 "$STAGE/.check-err" 2>/dev/null)"
  elif [ "$RC" -ne 0 ] || [ "$CHECK" != "$(printf 'ok\n_collections')" ]; then
    refuse "the archive's database is damaged or not a killBottleneck database. Try an older backup." "$CHECK"
  fi
  rm -f "$STAGE/.check-err"

  # Was the instance running? An error of `docker compose ps` is not the same as "stopped".
  RUNNING=$(docker compose ps --status running -q killbottleneck) || refuse "cannot tell whether the instance is running (docker compose ps failed)."
  WAS_RUNNING=0; [ -z "$RUNNING" ] || WAS_RUNNING=1
  # Every earlier copy is kept under its own name: removing the previous one used to fail on files the
  # container owns, after the instance had already been stopped.
  STAMP=$(date +%Y%m%d-%H%M%S)
  OLD="pb_data.old-$STAMP"; n=1
  while [ -e "$OLD" ]; do OLD="pb_data.old-$STAMP-$n"; n=$((n + 1)); done
  FAILED="pb_data.restore-failed-$STAMP"; n=1
  while [ -e "$FAILED" ]; do FAILED="pb_data.restore-failed-$STAMP-$n"; n=$((n + 1)); done

  # start + wait until /api/health answers inside the container
  start_and_check() {
    docker compose start || return 1
    local i=0 limit="${KB_RESTORE_HEALTH_TIMEOUT:-90}"
    while [ "$i" -lt "$limit" ]; do
      if docker compose exec -T killbottleneck wget -q -O /dev/null http://127.0.0.1:8090/api/health 2>/dev/null; then return 0; fi
      sleep 1; i=$((i + 1))
    done
    return 1
  }
  # the instance comes back the way it was found, whatever the outcome
  back_as_found() { [ "$WAS_RUNNING" = 0 ] || start_and_check; }

  if [ "$WAS_RUNNING" = 1 ]; then
    echo "Stopping killBottleneck…"
    docker compose stop || { back_as_found || true; echo "Could not stop the instance; nothing was changed." >&2; exit 1; }
  fi
  echo "Restoring data from $2 …"
  HAD_DATA=0
  if [ -e pb_data ]; then
    mv pb_data "$OLD" || { back_as_found || true; echo "Could not move the live data aside; nothing was changed." >&2; exit 1; }
    HAD_DATA=1
  fi
  if ! mv "$STAGE/pb_data" pb_data; then
    [ "$HAD_DATA" = 0 ] || mv "$OLD" pb_data
    back_as_found || true
    echo "Could not put the restored data in place; the previous data is back in pb_data." >&2
    exit 1
  fi
  cleanup_restore

  if [ "$WAS_RUNNING" = 1 ]; then
    echo "Starting killBottleneck…"
    if ! start_and_check; then
      echo "The instance did not come up healthy on the restored data — rolling back to the previous data …" >&2
      docker compose stop >/dev/null 2>&1 || true
      if [ "$HAD_DATA" = 0 ]; then
        echo "There was no previous data to roll back to; the archive's data stays in $PWD/pb_data." >&2
        exit 1
      fi
      PREV_AT="$OLD"; NEW_AT="pb_data"
      if mv pb_data "$FAILED"; then
        NEW_AT="$FAILED"
        if mv "$OLD" pb_data; then PREV_AT="pb_data"; fi
      fi
      if [ "$PREV_AT" = "pb_data" ] && [ "$NEW_AT" != "pb_data" ] && start_and_check; then
        echo "Rolled back: the instance runs on the previous data again. The archive's data is kept in $FAILED." >&2
      else
        echo "The rollback could not be confirmed. Both copies are kept:" >&2
        echo "  previous data: $PWD/$PREV_AT" >&2
        echo "  archive's data: $PWD/$NEW_AT" >&2
        echo "Check them before deleting anything; the live folder is $PWD/pb_data." >&2
      fi
      exit 1
    fi
  else
    echo "The instance was not running; start it with: docker compose up -d"
  fi
  if [ "$HAD_DATA" = 1 ]; then
    echo "Done. Previous data kept in $OLD — delete it once you have checked the restore."
  else
    echo "Done."
  fi
else
  # KB-12 (external review 14. 12. 2026): the archive, the staging folder and the temporary file are the
  # owner's only from their first byte (chmod 600 at the end left a readable window)
  umask 077
  OUT="kb-backup-$(date +%F).tgz"
  # One backup at a time: two runs shared the staging folder and the archive of the day and broke each other.
  LOCK=".kb-backup.lock"
  LOCKDIR=""
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$LOCK"
    flock -n 9 || { echo "Another backup is already running (lock $LOCK) — try again when it finishes." >&2; exit 1; }
  else
    mkdir "$LOCK.d" 2>/dev/null || { echo "Another backup is already running ($LOCK.d) — if none is, remove that folder." >&2; exit 1; }
    LOCKDIR="$LOCK.d"
  fi
  TMP=""
  # PocketBase keeps its SQLite databases in WAL mode, so a plain tar of a RUNNING instance
  # reads data.db and data.db-wal at different moments. Under write load 4 of 35 such
  # archives had a broken primary-key index (count(*) fine, record by id gone) and nothing
  # noticed — not the backup, not the restore (code analysis 3, S8-09, 4 Nov 2026). While
  # the container runs, the databases are therefore snapshotted with sqlite3 ".backup"
  # (one consistent moment, no -wal/-shm) and packed from a staging folder together with
  # the rest of pb_data. The archive keeps the pb_data/… layout, so old archives restore
  # the same way. A stopped container writes nothing — plain tar is fine then.
  TARDIR="."
  STAGE=""
  SNAP=".kb-backup-snapshot"   # inside the volume: the container writes it, the host only reads it
  # Clean up whatever this run left behind — the staging folder on the host and the snapshot
  # inside the volume (a failed cp/tar would otherwise leave a second full copy of the database there).
  uklid() {
    [ -z "$TMP" ] || rm -f "$TMP"
    [ -z "$LOCKDIR" ] || rmdir "$LOCKDIR" 2>/dev/null || true
    [ -z "$STAGE" ] || rm -rf "$STAGE"
    [ ! -e "pb_data/$SNAP" ] || docker compose exec -T killbottleneck rm -rf "/app/pb_data/$SNAP" 2>/dev/null || rm -rf "pb_data/$SNAP" 2>/dev/null || true
  }
  trap uklid EXIT
  # An error of `docker compose ps` is not "stopped": a plain tar of a running instance is the inconsistent copy
  # the snapshot below exists to avoid.
  RUNNING=$(docker compose ps --status running -q killbottleneck) \
    || { echo "Cannot tell whether the instance is running (docker compose ps failed) — no backup made." >&2; exit 1; }
  if [ -n "$RUNNING" ]; then
    STAGE="pb_data.backup-tmp"
    rm -rf "$STAGE"; mkdir -m 700 "$STAGE"; mkdir "$STAGE/pb_data"
    echo "Taking a consistent database snapshot (the instance keeps running) …"
    docker compose exec -T killbottleneck sh -c "rm -rf /app/pb_data/$SNAP && mkdir /app/pb_data/$SNAP \
        && sqlite3 /app/pb_data/data.db \".backup '/app/pb_data/$SNAP/data.db'\" \
        && { [ ! -f /app/pb_data/auxiliary.db ] || sqlite3 /app/pb_data/auxiliary.db \".backup '/app/pb_data/$SNAP/auxiliary.db'\"; }" \
      || { echo "Snapshot failed — an image older than 4 Nov 2026 has no sqlite3; rebuild with: docker compose up -d --build" >&2; exit 1; }
    # Everything else (uploaded files in storage/, …) goes next to the snapshot: hard links
    # where the system allows them (no second copy of the uploads), a real copy otherwise.
    for f in pb_data/* pb_data/.[!.]*; do
      [ -e "$f" ] || continue
      case "${f#pb_data/}" in data.db|data.db-*|auxiliary.db|auxiliary.db-*|"$SNAP") continue;; esac
      cp -al "$f" "$STAGE/pb_data/" 2>/dev/null || { rm -rf "$STAGE/pb_data/${f#pb_data/}"; cp -a "$f" "$STAGE/pb_data/"; }
    done
    cp "pb_data/$SNAP"/*.db "$STAGE/pb_data/"
    docker compose exec -T killbottleneck rm -rf "/app/pb_data/$SNAP" || rm -rf "pb_data/$SNAP" || true
    TARDIR="$STAGE"
  fi
  # The archive is written to a temporary file next to the target, read back, and only then renamed over it
  # (atomic on one file system): a failure half way (full disk, tar or gpg error) used to leave a broken
  # archive in place of the earlier good one of the same day.
  [ -z "${KB_BACKUP_PASSPHRASE:-}" ] || OUT="${OUT}.gpg"
  TMP="${OUT}.tmp-$$"
  failed() { echo "Backup failed: $1 — the previous $OUT (if any) is untouched." >&2; exit 1; }
  if [ -n "${KB_BACKUP_PASSPHRASE:-}" ]; then
    tar cz -C "$TARDIR" pb_data | gpg --batch --yes --symmetric --cipher-algo AES256 \
      --passphrase-fd 3 -o "$TMP" 3<<<"${KB_BACKUP_PASSPHRASE}" || failed "packing or encryption error"
    gpg --batch --quiet --passphrase-fd 3 -d "$TMP" 3<<<"${KB_BACKUP_PASSPHRASE}" 2>/dev/null | tar tz >/dev/null \
      || failed "the new archive does not read back"
  else
    tar czf "$TMP" -C "$TARDIR" pb_data || failed "packing error"
    tar tzf "$TMP" >/dev/null || failed "the new archive does not read back"
    echo "Note: the archive is NOT encrypted — export KB_BACKUP_PASSPHRASE to encrypt backups."
  fi
  chmod 600 "$TMP"
  mv -f "$TMP" "$OUT"
  TMP=""
  echo "Backup created: $OUT ($(du -h "$OUT" | cut -f1))"
fi
