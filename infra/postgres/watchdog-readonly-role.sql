-- ClawAI Security Watchdog: read-only monitoring role for ONE Postgres instance.
--
-- Least privilege by construction: LOGIN + the built-in `pg_monitor` group + CONNECT on the one
-- database it is applied to + SELECT on the pg_hba_file_rules catalog view. No table, sequence or
-- function privilege on any application object, never a superuser, never CREATE anything.
-- `pg_monitor` = pg_read_all_settings + pg_read_all_stats + pg_stat_scan_tables.
--
-- Idempotent: run it as often as you like; it creates the role the first time and re-asserts the
-- same attributes, grants and password afterwards (so a re-run also repairs drift).
--
-- The password is NEVER in this file. Supply it at run time as a psql variable; the provisioning
-- script `infra/watchdog-db-provision/provision.sh` feeds it on stdin, never on a command line:
--
--   { printf '\set wd_password %s\n' "'<password>'"; cat watchdog-readonly-role.sql; } \
--     | psql -v ON_ERROR_STOP=1 -U <superuser> -d <the application database>
--
-- Optional: -v wd_role=<name>   (default watchdog_monitor)
--
-- The role is applied inside the database the watcher connects to (grants on pg_catalog objects are
-- per database), so run it once per instance, in that instance's application database.

\if :{?wd_password}
\else
  \echo 'watchdog-readonly-role.sql: set -v wd_password / \set wd_password before running'
  \quit 3
\endif
\if :{?wd_role}
\else
  \set wd_role watchdog_monitor
\endif

-- Keep the password out of the server log even when log_statement = all.
SET client_min_messages = warning;
SET log_statement = 'none';
SET log_min_duration_statement = -1;

SELECT set_config('watchdog.role', :'wd_role', false) AS _role,
       set_config('watchdog.pw', :'wd_password', false) AS _pw \gset

DO $provision$
DECLARE
  monitor_role text := current_setting('watchdog.role');
  monitor_pw   text := current_setting('watchdog.pw');
  leaked       integer;
BEGIN
  IF length(monitor_pw) < 24 THEN
    RAISE EXCEPTION 'watchdog monitor password must be at least 24 characters';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = monitor_role) THEN
    EXECUTE format(
      'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5',
      monitor_role, monitor_pw);
  ELSE
    EXECUTE format(
      'ALTER ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5',
      monitor_role, monitor_pw);
  END IF;

  EXECUTE format('GRANT pg_monitor TO %I', monitor_role);
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), monitor_role);
  -- pg_hba_file_rules is superuser-only by default; this is the only extra privilege.
  EXECUTE format('GRANT SELECT ON pg_catalog.pg_hba_file_rules TO %I', monitor_role);
  EXECUTE format('GRANT EXECUTE ON FUNCTION pg_catalog.pg_hba_file_rules() TO %I', monitor_role);
  -- Belt and braces: a monitoring session can never write or hold a query for long.
  EXECUTE format('ALTER ROLE %I SET default_transaction_read_only = on', monitor_role);
  EXECUTE format('ALTER ROLE %I SET statement_timeout = ''10s''', monitor_role);
  EXECUTE format('ALTER ROLE %I SET idle_in_transaction_session_timeout = ''10s''', monitor_role);

  -- Prove the result: no privilege on any user-schema object.
  SELECT count(*) INTO leaked
  FROM information_schema.role_table_grants
  WHERE grantee = monitor_role AND table_schema NOT IN ('pg_catalog', 'information_schema');
  IF leaked > 0 THEN
    RAISE EXCEPTION 'watchdog monitor role holds % table privilege(s) on application objects', leaked;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = monitor_role AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)) THEN
    RAISE EXCEPTION 'watchdog monitor role has an elevated attribute';
  END IF;
END
$provision$;

SELECT set_config('watchdog.pw', '', false) AS _cleared \gset
RESET log_statement;
RESET log_min_duration_statement;
\echo watchdog monitor role is in place
