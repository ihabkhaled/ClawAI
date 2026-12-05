/**
 * Auto-action is OFF by default and must stay that way until an explicit opt-in: this service
 * reads production logs, network traffic, container state, databases and certs and runs AI
 * models over what it finds, so a false "confirmed-threat" verdict must never be able to take an
 * action (stopping a container, banning an IP, rotating a credential, …) on its own. Every
 * watcher must check this flag before taking any remediation step, and treat it as `false` when
 * unset. Flip it only after an admin approval flow exists on the dashboard.
 */
export const WATCHDOG_AUTO_ACTION_ENABLED = process.env['WATCHDOG_AUTO_ACTION_ENABLED'] === 'true';

/**
 * The `db-postgres` watcher (`src/watchers/db-postgres/`) watches Postgres
 * METADATA only by default — connection counts, query rates, failed-auth
 * attempts, and injection-shaped query patterns. It never inspects which
 * table or column a query touched unless this flag is explicitly turned on.
 *
 * OFF by default: knowing *that* a query touched a column named e.g.
 * `password`/`card`/`ssn` is already more visibility into another service's
 * schema than a watchdog should have without an explicit admin opt-in — even
 * though, when this is on, only the fact of access is ever recorded, never
 * the row's actual contents. Flip it on only once an admin has deliberately
 * decided that trade-off is worth it for this environment.
 */
export const WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED =
  process.env['WATCHDOG_POSTGRES_ROW_LEVEL_FLAGGING_ENABLED'] === 'true';
