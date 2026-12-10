#!/usr/bin/env bash
# Fails when there has been no good backup for CLAW_BACKUP_MAX_AGE_HOURS (26). Run hourly by claw-backup-check.timer.
# The failed unit is how the owner hears about it: the watchdog host collector reports `systemctl --failed`, and the
# security watchdog turns that into an alert email. Runbook: docs/11-runbooks/runbook-backups.md
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=backup-lib.sh
. "$SCRIPT_DIR/backup-lib.sh"
load_config

status="$CLAW_BACKUP_STATE_DIR/status.json"
marker="$CLAW_BACKUP_STATE_DIR/last-success"

if [ ! -f "$marker" ]; then
  [ -f "$status" ] && cat "$status" >&2
  die "no backup has ever succeeded"
fi
last="$(cat "$marker")"
[[ "$last" =~ ^[0-9]+$ ]] || die "$marker is unreadable"
age_hours=$((($(date -u +%s) - last) / 3600))
if [ "$age_hours" -ge "$CLAW_BACKUP_MAX_AGE_HOURS" ]; then
  [ -f "$status" ] && cat "$status" >&2
  die "the last good backup is $age_hours hours old (limit $CLAW_BACKUP_MAX_AGE_HOURS)"
fi
log "OK: the last good backup is $age_hours hours old"
