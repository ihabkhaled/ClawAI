/**
 * Decides whether an event may be labelled as the work of a signed own-pass actor.
 *
 * Everything here is strict and one-way: the function returns a name or `null`, never changes
 * severity, never drops an event and never throws. A pass says who was working and when; it
 * says nothing about whether a given event was that work.
 */
import { canonicalAddress, parseAddress } from '../ip-intel/ip-address';
import type { WatchdogEvent } from '../shared/event-bus';
import {
  OWN_PASS_ALLOWED_KINDS,
  OWN_PASS_DOMAIN_SCOPES,
  OWN_PASS_KIND_SEPARATOR,
} from './own-pass-label.constants';
import type { AcceptedPass, OwnPassLabel } from './own-pass-label.types';
import { OwnPassScope } from './own-pass.types';

/** Parses an ISO timestamp to epoch milliseconds, or `undefined` when it is not a valid date. */
function timestampOf(text: string): number | undefined {
  const value = Date.parse(text);
  return Number.isNaN(value) ? undefined : value;
}

/** Compares addresses in their canonical spelling; unparseable text matches nothing. */
function sameAddress(left: string, right: string): boolean {
  if (parseAddress(left) === null || parseAddress(right) === null) return false;
  return canonicalAddress(left) === canonicalAddress(right);
}

/** True only when every part of `rawEvidence.kind` (joined with `+`) is an allowed kind. */
function hasOnlyAllowedKinds(event: WatchdogEvent): boolean {
  const kind = event.rawEvidence['kind'];
  if (typeof kind !== 'string') return false;
  const parts = kind.split(OWN_PASS_KIND_SEPARATOR).map((part) => part.trim());
  return parts.every((part) => OWN_PASS_ALLOWED_KINDS.includes(part));
}

/** The event time must lie inside the pass window, inclusive at both ends. */
function isInsidePassWindow(eventMs: number | undefined, pass: AcceptedPass['pass']): boolean {
  if (eventMs === undefined) return false;
  return eventMs >= pass.issuedAt && eventMs <= pass.expiresAt;
}

/** Anything seen from an address (web attacks arrive as `log` events too) must be the pass's own. */
function isSameOrigin(event: WatchdogEvent, pass: AcceptedPass, scope: OwnPassScope): boolean {
  const needsAddress = scope === OwnPassScope.Web || parseAddress(event.source) !== null;
  return !needsAddress || sameAddress(event.source, pass.fromAddress);
}

/**
 * Returns the actor whose pass may label this event as our work, or `null`.
 *
 * A label needs all of: a known domain scope, the scope listed on a pass, the event time
 * inside that pass's window, the same origin for web scope, and only allowed evidence kinds.
 * When several passes qualify, the earliest issued one wins, so the answer is deterministic.
 */
export function ownWorkLabel(event: WatchdogEvent, passes: readonly AcceptedPass[]): OwnPassLabel {
  const scope = OWN_PASS_DOMAIN_SCOPES[event.domain];
  if (scope === undefined) return null;
  if (!hasOnlyAllowedKinds(event)) return null;
  const eventMs = timestampOf(event.detectedAt);
  if (eventMs === undefined) return null;

  let chosen: AcceptedPass | null = null;
  for (const candidate of passes) {
    if (!candidate.pass.scopes.includes(scope)) continue;
    if (!isInsidePassWindow(eventMs, candidate.pass)) continue;
    if (!isSameOrigin(event, candidate, scope)) continue;
    if (chosen === null || candidate.pass.issuedAt < chosen.pass.issuedAt) chosen = candidate;
  }
  return chosen === null ? null : chosen.pass.actor;
}
