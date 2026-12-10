#!/usr/bin/env bash
# Installs (or updates) the watchdog host collector. Idempotent: run it again after any change under infra/host/.
# Usage: sudo bash infra/host/install-watchdog-collector.sh [--check]
#   --check   only verify an installed collector (service active, fresh files); change nothing.
# The unit runs the script straight from /srv/clawai (like claw-crawler-ranges.service), so a normal deploy that
# updates the repository updates the collector; this script only installs the unit and the output directory.
set -euo pipefail

REPO="${CLAW_REPO:-/srv/clawai}"
OUT=/var/lib/claw-watchdog-host
UNIT=claw-watchdog-collector.service

verify() {
  systemctl is-active --quiet "$UNIT" || { echo "FAIL: $UNIT is not active" >&2; return 1; }
  local file age bad=0 files="docker.json network.json fail2ban.json host.json collector.json"
  # The sign-in log copy exists only where the host has the log. The watchdog container reads it as group adm.
  if [ -f /var/log/auth.log ]; then
    files="$files auth.log"
    if [ -f "$OUT/auth.log" ] && [ "$(stat -c '%a %G' "$OUT/auth.log")" != "640 adm" ]; then
      echo "FAIL: $OUT/auth.log is $(stat -c '%a %G' "$OUT/auth.log"), expected 640 adm" >&2; bad=1
    fi
  fi
  for file in $files; do
    if [ ! -f "$OUT/$file" ]; then echo "FAIL: $OUT/$file missing" >&2; bad=1; continue; fi
    age=$(( $(date +%s) - $(stat -c %Y "$OUT/$file") ))
    if [ "$age" -gt 120 ]; then echo "FAIL: $file is ${age}s old" >&2; bad=1; fi
  done
  [ -f "$OUT/collector-error.json" ] && { echo "FAIL: collector-error.json present:" >&2; cat "$OUT/collector-error.json" >&2; bad=1; }
  echo "failed parts: $(python3 -I -c 'import json,sys;print(json.load(open(sys.argv[1]))["errors"] or "none")' "$OUT/collector.json")"
  [ "$bad" -eq 0 ] && echo "OK: collector is writing fresh snapshots to $OUT"
  return "$bad"
}

if [ "${1:-}" = "--check" ]; then verify; exit $?; fi

[ "$(id -u)" -eq 0 ] || { echo "run as root (sudo)" >&2; exit 1; }
for tool in python3 docker ss fail2ban-client systemctl; do
  command -v "$tool" >/dev/null || echo "WARN: $tool not found; that part of the snapshot will be missing" >&2
done
[ -f "$REPO/infra/host/claw-watchdog-collector.py" ] || { echo "no collector at $REPO/infra/host" >&2; exit 1; }
python3 -I -m py_compile "$REPO/infra/host/claw-watchdog-collector.py"

# 0755: the watchdog container (uid 1001) reads it through a read-only mount. The JSON files are 0644 and hold no
# secrets; the copy of auth.log is 0640 root:adm, the same readers as the original.
install -d -m 0755 -o root -g root "$OUT"
install -m 0644 "$REPO/infra/host/$UNIT" "/etc/systemd/system/$UNIT"
systemctl daemon-reload
systemctl enable "$UNIT" >/dev/null
systemctl restart "$UNIT"
echo "installed $UNIT; waiting for the first snapshot..."
for _ in $(seq 1 20); do [ -f "$OUT/collector.json" ] && break; sleep 1; done
sleep 2
verify
