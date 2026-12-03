#!/bin/sh
# Entry point of the `highlight-clamav` container (ADR-259). Runs as the clamav user (uid 1000) on a read-only
# root; the signatures and the scan scratch folder are on the one named volume, /var/lib/clamav.
#
#  1. empty the scratch folder (a stream left by a killed scan is never kept);
#  2. fetch the signatures only when the volume has none (the image ships a set, so this is rare);
#  3. start clamd (scans) and wait until it answers;
#  4. only then start freshclam (updates). Its NotifyClamd needs a listening clamd: started first, it updated the
#     files while clamd was still loading, got "Connection refused", and clamd stayed on the old database;
#  5. watch both. When either stops, this script exits, so the restart policy starts the container again. An
#     unhealthy scanner means the upload check retries and then refuses: it never means an unscanned file is accepted.
set -eu

CONFIG=/etc/claw-clamav
DATABASE=/var/lib/clamav
SCRATCH="$DATABASE/scratch"
# How long clamd may take to answer: the health check's start period (180 s) plus its 5 retries of 30 s, the point
# where Docker calls the container unhealthy. Inside the deployer's 420 s health wait.
CLAMD_WAIT_SECONDS=330

mkdir -p "$SCRATCH"
chmod 700 "$SCRATCH"
find "$SCRATCH" -mindepth 1 -delete

if [ ! -f "$DATABASE/main.cvd" ] && [ ! -f "$DATABASE/main.cld" ]; then
  echo "no signatures on the volume: downloading them"
  freshclam --foreground --stdout --config-file="$CONFIG/freshclam.conf"
fi

clamd --foreground --config-file="$CONFIG/clamd.conf" &
CLAMD_PID=$!
FRESHCLAM_PID=""

stop() {
  kill "$CLAMD_PID" ${FRESHCLAM_PID:+"$FRESHCLAM_PID"} 2>/dev/null || true
  wait 2>/dev/null || true
  exit 0
}
trap stop TERM INT

waited=0
until clamdcheck.sh >/dev/null 2>&1; do
  if ! kill -0 "$CLAMD_PID" 2>/dev/null; then
    echo "clamd stopped while loading: exiting so the container is restarted" >&2
    exit 1
  fi
  if [ "$waited" -ge "$CLAMD_WAIT_SECONDS" ]; then
    echo "clamd did not answer within ${CLAMD_WAIT_SECONDS}s: exiting so the container is restarted" >&2
    exit 1
  fi
  sleep 2 &
  wait $! || true
  waited=$((waited + 2))
done

freshclam --daemon --foreground --stdout --config-file="$CONFIG/freshclam.conf" &
FRESHCLAM_PID=$!

while kill -0 "$CLAMD_PID" 2>/dev/null && kill -0 "$FRESHCLAM_PID" 2>/dev/null; do
  sleep 5 &
  wait $! || true
done
echo "clamd or freshclam stopped: exiting so the container is restarted" >&2
exit 1
