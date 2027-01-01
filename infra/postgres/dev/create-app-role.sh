#!/bin/sh
# Pentest 2026-12-05 (H2): the role every service's DATABASE_URL used was the instance's bootstrap
# user (POSTGRES_USER, always a Postgres SUPERUSER by construction of the official image) — proven
# live to allow COPY ... PROGRAM / untrusted-PL / lo_* arbitrary command execution inside the (root)
# database container. This script runs once, as that superuser, only on a FRESH data directory
# (docker-entrypoint-initdb.d scripts never re-run against an initialized volume), and creates a
# second, ordinary role that owns nothing more than this one instance's one application database:
# no SUPERUSER, no CREATEDB, no CREATEROLE, no REPLICATION, no BYPASSRLS. Every service's compose
# entry now points its DATABASE_URL at THIS role, never at $POSTGRES_USER.
#
# Judgment call (documented per rules/25): this is ONE role that both runs migrations and serves the
# app, rather than splitting "migrate" and "runtime" credentials the way the Highlight worker splits
# claw_highlight_worker from its gateway. Every service's prisma.config.ts and PrismaService read the
# SAME single <SERVICE>_DATABASE_URL env var (confirmed by reading both), so a real migrate/runtime
# split would mean changing ~20 services' config and PrismaService in the same change — a much larger
# and riskier edit than this security fix calls for. Owning its own schema (GRANT ... ON SCHEMA
# public, not database-wide superuser) is still enough to run the migrations AND to close the
# COPY PROGRAM / lo_import / untrusted-C-extension escalation, because none of those are available to
# a non-superuser regardless of schema ownership. Extensions this instance's migrations need
# (pgvector, pg_trgm, unaccent) are created HERE, by the superuser, before the app role ever connects,
# so the app role's own `CREATE EXTENSION IF NOT EXISTS` calls are no-ops.
#
# CREATE on this one database lets the role create schemas in it: Prisma 8 keeps its signature and ledger
# in a schema of its own, `prisma`. It gives no right on any other database and none of the powers above.
#
# Env vars (set per service in docker-compose.dev.databases.yml):
#   APP_DB_USER       - the new role's name (default claw_app)
#   APP_DB_PASSWORD   - the new role's password (required)
#   APP_DB_EXTENSIONS - space-separated extension names to pre-create (optional)
set -e

: "${APP_DB_USER:=claw_app}"
if [ -z "${APP_DB_PASSWORD:-}" ]; then
  echo "create-app-role.sh: APP_DB_PASSWORD is not set, refusing to create a passwordless role" >&2
  exit 1
fi

for ext in ${APP_DB_EXTENSIONS:-}; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    -c "CREATE EXTENSION IF NOT EXISTS \"$ext\";"
done

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-EOSQL
  DO \$\$
  BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$APP_DB_USER') THEN
      CREATE ROLE "$APP_DB_USER" LOGIN PASSWORD '$APP_DB_PASSWORD'
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    ELSE
      ALTER ROLE "$APP_DB_USER" WITH LOGIN PASSWORD '$APP_DB_PASSWORD'
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
  END
  \$\$;

  GRANT CONNECT, CREATE ON DATABASE "$POSTGRES_DB" TO "$APP_DB_USER";
  GRANT USAGE, CREATE ON SCHEMA public TO "$APP_DB_USER";
  GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO "$APP_DB_USER";
  GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO "$APP_DB_USER";
  ALTER DEFAULT PRIVILEGES FOR ROLE "$POSTGRES_USER" IN SCHEMA public GRANT ALL ON TABLES TO "$APP_DB_USER";
  ALTER DEFAULT PRIVILEGES FOR ROLE "$POSTGRES_USER" IN SCHEMA public GRANT ALL ON SEQUENCES TO "$APP_DB_USER";
EOSQL

echo "create-app-role.sh: $APP_DB_USER is ready on $POSTGRES_DB (non-superuser)"
