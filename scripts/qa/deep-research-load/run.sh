#!/usr/bin/env bash
# Deep research heavy-load and crash lane. Real auth-service and research-service (api + 2 workers), real PostgreSQL,
# Redis and RabbitMQ; search, pages, models, routing, connector and chat are fakes. Throwaway claw-drload-* containers
# on two --internal networks: nothing can leave the machine, so no provider is ever paid.
#   bash run.sh all | build | up | scenarios [name...] | crash | deleted | down
set -euo pipefail
export MSYS_NO_PATHCONV=1
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd -W 2>/dev/null || pwd)"
P=claw-drload
PUB=$P-pub PRIV=$P-priv
RESEARCH_BASE="${DRLOAD_RESEARCH_BASE:-claw-research-service:latest}"
AUTH_BASE="${DRLOAD_AUTH_BASE:-claw-auth-service:latest}"
NODE_IMAGE="node:$(cat "$ROOT/.nvmrc")-bookworm-slim"
# Made-up values for this stack only; none of them is a secret.
TOKEN=load-test-only-service-value-000000000
COMMON="-e NODE_ENV=production -e REDIS_URL=redis://$P-redis:6379 -e RABBITMQ_URL=amqp://st:st-local-only@$P-rabbit:5672 -e JWT_SECRET=load-test-only-jwt-value-not-a-secret-000 -e ENCRYPTION_KEY=$(printf '0%.0s' $(seq 1 64)) -e INTER_SERVICE_AUTH_TOKEN=$TOKEN -e AUTH_SERVICE_URL=http://auth-service:4001 -e CONNECTOR_SERVICE_URL=http://connector-service:4003 -e ROUTING_SERVICE_URL=http://routing-service:4004 -e CHAT_SERVICE_URL=http://chat-service:4002 -e FILE_SERVICE_URL=http://file-service:4006 -e PAYMENT_SERVICE_URL=http://chat-service:4002 -e RESEARCH_HEADLESS_RENDER_ENABLED=false -e LOG_LEVEL=info"
FAILED=0

health() {
  for _ in $(seq 1 90); do
    docker exec "$1" node -e "fetch('http://127.0.0.1:$2/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >/dev/null 2>&1 && return 0
    sleep 2
  done
  docker logs --tail 40 "$1"
  return 1
}
sql() { docker exec -i $P-pg psql -q -v ON_ERROR_STOP=1 -U claw -d "$1" >/dev/null; }

build() {
  for pair in "research-service $RESEARCH_BASE research" "auth-service $AUTH_BASE auth"; do
    set -- $pair
    docker build -q -f "$HERE/Dockerfile" --build-arg SERVICE="$1" --build-arg BASE="$2" -t "$P-$3" "$ROOT"
  done
}

auth_up() {
  docker rm -f $P-auth >/dev/null 2>&1 || true
  docker run -d --name $P-auth --network $PRIV --network-alias auth-service --cpus 2 --memory 1500m $COMMON -e AUTH_DATABASE_URL=postgresql://claw:st-local-only@$P-pg:5432/auth -e AUTH_PORT=4001 -e THROTTLE_LIMIT=1000000 -e ADMIN_EMAIL=admin@drload.example.com -e ADMIN_USERNAME=drloadadmin -e ADMIN_PASSWORD=St-local-only-pw-0001 --entrypoint sh $P-auth -c 'cd /app/apps/claw-auth-service && until npx --no-install prisma7 migrate deploy; do sleep 3; done && (npx --no-install prisma7 db seed || echo SEEDFAIL) && rm -rf dist/generated && mkdir -p dist/generated && cp -R src/generated/. dist/generated/ && exec node dist/main.js' >/dev/null
  health $P-auth 4001
}

worker_up() {
  docker rm -f $P-worker$1 >/dev/null 2>&1 || true
  docker create --name $P-worker$1 --network $PRIV --cpus 1 --memory 1500m --memory-swap 1500m --init $COMMON -e RESEARCH_DATABASE_URL=postgresql://claw:st-local-only@$P-pg:5432/research -e RESEARCH_ROLE=worker -e NODE_OPTIONS=--max-old-space-size=1024 $P-research node dist/main.js >/dev/null
  docker network connect $PUB $P-worker$1
  docker start $P-worker$1 >/dev/null
}

up() {
  down
  docker network create --internal --subnet 11.79.0.0/24 $PUB >/dev/null
  docker network create --internal --subnet 10.231.19.0/24 $PRIV >/dev/null
  docker run -d --name $P-pg --network $PRIV --cpus 2 --memory 1500m -e POSTGRES_USER=claw -e POSTGRES_PASSWORD=st-local-only -e POSTGRES_DB=research pgvector/pgvector:pg16-bookworm >/dev/null
  docker run -d --name $P-redis --network $PRIV --memory 256m redis:8-alpine >/dev/null
  docker run -d --name $P-rabbit --network $PRIV --memory 600m -e RABBITMQ_DEFAULT_USER=st -e RABBITMQ_DEFAULT_PASS=st-local-only rabbitmq:4-alpine >/dev/null
  aliases=""
  for i in $(seq 0 199); do aliases="$aliases --network-alias $(printf 'site%03d.example-web.net' "$i")"; done
  docker create --name $P-mock --network $PUB $aliases --memory 500m -v "$HERE:/harness:ro" -e PRIVATE_IP=10.231.19.250 "$NODE_IMAGE" node /harness/mock.mjs >/dev/null
  docker network connect --ip 10.231.19.250 --alias routing-service --alias connector-service --alias chat-service --alias searx --alias llm $PRIV $P-mock
  docker start $P-mock >/dev/null
  for _ in $(seq 1 60); do docker exec $P-pg pg_isready -U claw -d research >/dev/null 2>&1 && break; sleep 1; done
  sleep 3
  echo 'CREATE DATABASE auth' | sql research
  auth_up
  docker create --name $P-api --network $PRIV --cpus 1 --memory 1g $COMMON -e RESEARCH_DATABASE_URL=postgresql://claw:st-local-only@$P-pg:5432/research -e RESEARCH_ROLE=api $P-research sh -c "cd /app/apps/claw-research-service && npx --no-install prisma7 migrate deploy && node dist/main.js" >/dev/null
  docker network connect $PUB $P-api
  docker start $P-api >/dev/null
  health $P-api 4016
  sql auth <"$HERE/fixtures.sql"
  sql research <"$HERE/seed.sql"
  docker cp "$HERE/scenarios.cjs" $P-api:/tmp/scenarios.cjs
  worker_up 1
  worker_up 2
}

lane() { docker exec $P-api node /tmp/scenarios.cjs "$@" || FAILED=1; }
# A scenario prints its own PASS and FAIL lines; the run fails when any line is a FAIL.
checked() {
  local out
  out="$("$@" 2>&1)" || FAILED=1
  echo "$out" | grep -E '^(PASS|FAIL|CRASH|failed checks| )' || true
  if echo "$out" | grep -qE '^(FAIL|CRASH)'; then FAILED=1; fi
}

scenarios() {
  local names=("$@")
  [ ${#names[@]} -gt 0 ] || names=(double flood burst perUser cancels paid)
  for name in "${names[@]}"; do
    echo "== $name"
    checked lane "$name"
  done
}

# Both workers and auth-service die in the middle of 24 jobs; then the api dies with holds still open.
crash() {
  echo '== crash'
  checked lane reset
  checked lane load
  sleep 8
  docker kill $P-worker1 $P-worker2 $P-auth >/dev/null
  sleep 10
  docker start $P-auth >/dev/null
  health $P-auth 4001
  worker_up 1
  worker_up 2
  sleep 5
  docker kill $P-api >/dev/null
  docker start $P-api >/dev/null
  health $P-api 4016
  checked lane verify crash
}

# Jobs end while auth-service is down and their owners delete them before anything is settled.
deleted() {
  echo '== deleted'
  checked lane deleted-start
  docker stop -t 1 $P-auth >/dev/null
  checked lane deleted-cancel
  docker start $P-auth >/dev/null
  health $P-auth 4001
  # The delete route checks the session with auth-service, so it needs it up; nothing is settled yet.
  checked lane deleted-remove
  # A restart starts the retry loop again, at the short interval.
  docker restart -t 5 $P-api $P-worker1 $P-worker2 >/dev/null
  health $P-api 4016
  checked lane deleted-verify
}

# auth-service alone: admit and settle races on its real routes and tables.
auth_lane() {
  echo '== auth'
  echo "delete from credit_ledger_entries where user_id ~ '^(starter|paid|burst|rich|free)-'; delete from feature_usage_records where user_id ~ '^(starter|paid|burst|rich|free)-'; delete from users where id ~ '^(starter|paid|burst|rich|free)-'; delete from user_credit_wallets where user_id ~ '^(starter|paid|burst|rich|free)-'" | sql auth
  docker exec $P-redis redis-cli FLUSHALL >/dev/null
  echo "select st_users('starter','starter',20,0), st_users('paid','starter',20,3000000), st_users('burst','starter',60,5000000), st_users('rich','pro',10,100000000), st_users('free','free',20,0)" | sql auth
  docker cp "$HERE/auth-scenarios.cjs" $P-auth:/tmp/auth-scenarios.cjs
  checked docker exec $P-auth node /tmp/auth-scenarios.cjs
}

down() {
  docker rm -f -v $P-worker1 $P-worker2 $P-api $P-auth $P-mock $P-rabbit $P-redis $P-pg >/dev/null 2>&1 || true
  docker network rm $PUB $PRIV >/dev/null 2>&1 || true
}

command="${1:-all}"
shift || true
case "$command" in
  build) build ;;
  up) up ;;
  scenarios) scenarios "$@" ;;
  crash) crash ;;
  deleted) deleted ;;
  auth) auth_lane ;;
  down) down ;;
  all)
    build
    up
    scenarios
    crash
    deleted
    auth_lane
    down
    ;;
  *) echo "unknown command: $command" && exit 2 ;;
esac
if [ $FAILED -ne 0 ]; then echo 'LANE FAILED' && exit 1; fi
