#!/bin/bash
# The platform-connections browser lane, headless in a Linux container (never a window on this PC).
#   scripts/qa/connections-browser/run.sh build               test build of the frontend (once per product change)
#   scripts/qa/connections-browser/run.sh test [playwright args]
#   scripts/qa/connections-browser/run.sh all  [playwright args]
#   scripts/qa/connections-browser/run.sh unit [vitest file filters]   (the frontend unit tests of the files this lane touches)
# Copies the CURRENT files of this tree (no commit, a private temporary git index) into a Linux volume, builds
# the frontend with the deep-research lane's build.mjs, starts that lane's rig (fake API + edge + frontend),
# and runs apps/claw-frontend/playwright.plugin-connections-browser.config.ts with PLUGIN_E2E_FAKE=1.
# Screenshots land in $REPORTS/shots-connections, the JSON result in $REPORTS/report.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)
REPORTS=${REPORTS:-/d/Freelance/claw-slices/ca-bulk-reports}
IMAGE=${PW_IMAGE:-mcr.microsoft.com/playwright:v1.66.1-noble}
NAME=${BROWSER_CONTAINER:-claw-try-browser}
MODE=${1:-all}; shift || true
cd "$ROOT"
GITDIR=$(git rev-parse --git-dir); COMMON=$(git rev-parse --git-common-dir)
export GIT_INDEX_FILE="$GITDIR/index.browser"
git read-tree HEAD
# The services other agents edit are left at HEAD (the browser lane builds only the frontend and shared packages), and a
# file that vanishes while it is indexed (a scratch file of another agent) is retried.
for attempt in 1 2 3 4 5; do
  git add -A -- . ':!apps/claw-plugin-service' ':!apps/claw-chat-service' 2>/dev/null && break
  [ "$attempt" = 5 ] && { echo "could not index the tree"; exit 7; }
  sleep 2
done
TREE=$(git write-tree); rm -f "$GIT_INDEX_FILE"; unset GIT_INDEX_FILE
MSYS_NO_PATHCONV=1 docker run --rm --name "$NAME" --cpus 6 -e NODE_OPTIONS= -e CI=1 \
  -v claw-browser-linux:/work -v claw-browser-npm:/root/.npm \
  -v "$(cygpath -m "$COMMON")":/src.git:ro \
  -v "$(cygpath -m "$ROOT/scripts/qa/connections-browser")":/io:ro \
  -v "$(cygpath -m "$REPORTS")":/reports \
  "$IMAGE" bash /io/container.sh "$TREE" "$MODE" "$@"
