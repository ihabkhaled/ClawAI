#!/bin/sh
# Entry point of the `highlight-clamav` container (ADR-259). Runs as the clamav user (uid 1000) on a read-only
# root; the signatures and the scan scratch folder are on the one named volume, /var/lib/clamav.
#
#  1. empty the scratch folder (a stream left by a killed scan is never kept);
#  2. fetch the signatures only when the volume has none (the image ships a set, so this is rare);
#  3. start freshclam (updates) and clamd (scans) and watch both. When either stops, this script exits, so the
#     restart policy starts the container again. An unhealthy scanner means the upload check retries and then
#     refuses: it never means an unscanned file is accepted.
set -eu

CONFIG=/etc/claw-clamav
DATABASE=/var/lib/clamav
SCRATCH="$DATABASE/scratch"

mkdir -p "$SCRATCH"
chmod 700 "$SCRATCH"
find "$SCRATCH" -mindepth 1 -delete

if [ ! -f "$DATABASE/main.cvd" ] && [ ! -f "$DATABASE/main.cld" ]; then
  echo "no signatures on the volume: downloading them"
  freshclam --foreground --stdout --config-file="$CONFIG/freshclam.conf"
fi

freshclam --daemon --foreground --stdout --config-file="$CONFIG/freshclam.conf" &
FRESHCLAM_PID=$!
clamd --foreground --config-file="$CONFIG/clamd.conf" &
CLAMD_PID=$!

stop() {
  kill "$CLAMD_PID" "$FRESHCLAM_PID" 2>/dev/null || true
  wait 2>/dev/null || true
  exit 0
}
trap stop TERM INT

while kill -0 "$CLAMD_PID" 2>/dev/null && kill -0 "$FRESHCLAM_PID" 2>/dev/null; do
  sleep 5 &
  wait $! || true
done
echo "clamd or freshclam stopped: exiting so the container is restarted" >&2
exit 1
