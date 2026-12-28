/**
 * Tables for labelling an event as our own work.
 *
 * Both tables are allow-lists on purpose: a domain or an evidence kind that is not listed can never
 * be labelled "ours", so a new watcher is safe by default and has to be added here deliberately.
 */
import type { WatchdogDomain } from '../shared/event-bus';
import { OwnPassScope } from './own-pass.types';

/** Which scope of work a domain's events belong to. A domain missing here is never labelled. */
export const OWN_PASS_DOMAIN_SCOPES: Readonly<Partial<Record<WatchdogDomain, OwnPassScope>>> = {
  'db-postgres': OwnPassScope.Database,
  'db-redis': OwnPassScope.Database,
  'db-mongo': OwnPassScope.Database,
  container: OwnPassScope.Container,
  log: OwnPassScope.Server,
  nginx: OwnPassScope.Web,
  network: OwnPassScope.Web,
};

/**
 * The only evidence kinds our own deploys, backups and restarts produce.
 * invariant(security): a pass names an actor and a time, not the event; anything not listed here
 * (including a new watcher's kind) is never labelled ours, so an attacker who is active during a
 * pass window is still alerted. Never add a kind that grants access, hides logs, leaks data or
 * means an attack got through.
 */
export const OWN_PASS_ALLOWED_KINDS: readonly string[] = [
  // A deploy or restart stops, replaces and starts containers.
  'container-missing',
  'not-running',
  'unhealthy',
  // A backup or migration holds a query open.
  'long-running-query',
];

/** Separator used when several evidence kinds are joined into one `rawEvidence.kind`. */
export const OWN_PASS_KIND_SEPARATOR = '+';
