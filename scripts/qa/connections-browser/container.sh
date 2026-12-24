#!/bin/bash
# Runs inside the Playwright image. Arguments: <tree> <build|test|all|unit> [playwright or vitest args...]
set -eo pipefail
TREE=$1; MODE=$2; shift 2
git config --global --add safe.directory '*'; git config --global core.autocrlf false
git config --global user.name x; git config --global user.email x@example.com
[ -d /work/try/.git ] || git clone -q --shared --no-checkout /src.git /work/try
cd /work/try; git fetch -q /src.git '+refs/remotes/origin/main:refs/remotes/origin/main'
git config core.hooksPath /dev/null
git reset -q --hard "$(git commit-tree "$TREE" -p origin/main -m tmp)"
git clean -fdq -e node_modules -e '**/dist' -e '**/generated' -e '.next' -e tmp
L=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat .git/lock-hash 2>/dev/null || true)" != "$L" ]; then
  npm ci --ignore-scripts --prefer-offline --no-audit --no-fund >/tmp/ci.log 2>&1 || { tail -30 /tmp/ci.log; exit 9; }
  echo "$L" > .git/lock-hash
fi
if [ -z "$(fc-list :lang=ar 2>/dev/null)" ]; then
  (apt-get update -qq && apt-get install -y -qq fonts-noto-core fonts-noto-color-emoji) >/tmp/fonts.log 2>&1 || tail -5 /tmp/fonts.log
fi
APP=apps/claw-frontend
if [ "$MODE" = unit ]; then
  npm run -s affected:shared-build | tail -1
  cd "$APP" && exec npx vitest run "$@"
fi
if [ "$MODE" = build ] || [ "$MODE" = all ]; then
  npm run -s affected:shared-build | tail -1
  STAMP=$(git ls-tree -r HEAD "$APP/src" "$APP/public" "$APP/package.json" "$APP/next.config.ts" packages package-lock.json scripts/qa/deep-research-browser/build.mjs 2>/dev/null | sha256sum | cut -d' ' -f1)
  if [ "$(cat .git/build-stamp 2>/dev/null || true)" != "$STAMP" ] || [ ! -f "$APP/.next/standalone/apps/claw-frontend/server.js" ]; then
    node scripts/qa/deep-research-browser/build.mjs > /tmp/build.log 2>&1 || { tail -60 /tmp/build.log; exit 8; }
    echo "$STAMP" > .git/build-stamp; tail -2 /tmp/build.log
  else echo "build is current ($STAMP)"; fi
fi
[ "$MODE" = build ] && exit 0
export PLUGIN_E2E_FAKE=1 CONN_SHOTS=/reports/shots-connections
mkdir -p "$CONN_SHOTS" /reports/report
node scripts/qa/deep-research-browser/rig.mjs stop >/dev/null 2>&1 || true
node scripts/qa/deep-research-browser/rig.mjs start
trap 'node /work/try/scripts/qa/deep-research-browser/rig.mjs stop' EXIT
for i in $(seq 1 60); do curl -fs -o /dev/null http://127.0.0.1:3210/api/v1/__fake/log && break; sleep 1; done
cd "$APP"
set +e
rm -rf ../../tmp/plugin-connections-browser
npx playwright test -c playwright.plugin-connections-browser.config.ts "$@"
CODE=$?
cp -f ../../tmp/plugin-connections-browser/results.json /reports/report/kf-browser-results.json 2>/dev/null
rm -rf /reports/report/kf-output; cp -r ../../tmp/plugin-connections-browser/output /reports/report/kf-output 2>/dev/null
exit $CODE
