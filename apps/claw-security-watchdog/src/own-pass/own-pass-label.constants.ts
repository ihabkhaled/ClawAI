/**
 * Tables for labelling an event as our own work.
 *
 * Both tables are closed on purpose: a domain or an evidence kind that is not listed can never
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
 * Evidence kinds that describe harm already caused or an attack that got through.
 * invariant(security): a pass names an actor, not a licence; these events are never labelled
 * ours even inside a valid pass window, because claiming them would hide a real incident.
 */
export const OWN_PASS_FORBIDDEN_KINDS: readonly string[] = [
  'attack-served',
  'success-after-attack',
  'probe-succeeded',
  'credential-attack-succeeded',
  'injection-shaped-query',
  'watchers-silenced',
];

/** Separator used when several evidence kinds are joined into one `rawEvidence.kind`. */
export const OWN_PASS_KIND_SEPARATOR = '+';
