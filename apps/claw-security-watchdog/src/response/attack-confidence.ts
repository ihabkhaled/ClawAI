import { canonicalHostAddress, parseAddress } from '../ip-intel/ip-address';
import type { WatchdogEvent } from '../shared/event-bus';
import { setBounded } from '../watchers/bounded-map';
import {
  CORROBORATED_KINDS,
  CORROBORATION_MIN_REQUESTS,
  CORROBORATION_WINDOW_MS,
  CREDENTIAL_KIND,
  DECISIVE_KINDS,
  HOSTILE_KINDS,
  MAX_REASON_LENGTH,
  MAX_REQUESTS_KEPT_PER_ADDRESS,
  MAX_TRACKED_ADDRESSES,
} from './response.constants';
import type { BlockCandidate } from './response.types';

/** One hostile request from one address, as the confidence rule reads it. */
interface HostileRequest {
  atMs: number;
  /** Method and path: the same request repeated counts once. */
  request: string;
  kinds: string[];
  confirmed: boolean;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Only a finding from the nginx access log may block: its address is the first field, written by nginx
 * from the TCP connection. Every other log holds text a user can type.
 */
function webKinds(event: WatchdogEvent, accessLogPaths: readonly string[]): string[] {
  if (event.domain !== 'log') return [];
  if (!accessLogPaths.includes(textOf(event.rawEvidence['filePath']))) return [];
  const kinds = textOf(event.rawEvidence['kind']).split('+');
  return kinds.some((kind) => HOSTILE_KINDS.includes(kind)) ? kinds : [];
}

/**
 * Decides when a run of findings about one address is a confirmed attack. A single noisy hit never
 * is: only a hostile request that demonstrably got something back stands on its own.
 */
export class AttackConfidence {
  private readonly bySource = new Map<string, HostileRequest[]>();

  constructor(private readonly accessLogPaths: readonly string[]) {}

  /** The candidate to block when this finding confirms an attack, otherwise null. */
  observe(event: WatchdogEvent, atMs: number): BlockCandidate | null {
    const kinds = webKinds(event, this.accessLogPaths);
    if (kinds.length === 0 || parseAddress(event.source) === null) return null;
    const address = canonicalHostAddress(event.source);
    const evidence = asRecord(event.rawEvidence['evidence']);
    const current: HostileRequest = {
      atMs,
      request: `${textOf(evidence['method'])} ${textOf(evidence['path'])}`,
      kinds,
      confirmed: event.severity === 'confirmed-threat',
    };
    const recent = [
      ...(this.bySource.get(address) ?? []).filter(
        (entry) => atMs - entry.atMs < CORROBORATION_WINDOW_MS,
      ),
      current,
    ].slice(-MAX_REQUESTS_KEPT_PER_ADDRESS);
    setBounded(this.bySource, address, recent, MAX_TRACKED_ADDRESSES);

    const confirmedKind = confirmingKind(recent, evidence['attackSignatureSeen'] === true);
    if (confirmedKind === null) return null;
    const priorSuccess = asRecord(evidence['priorSuccess']);
    return {
      address,
      kind: confirmedKind,
      reason: event.summary.slice(0, MAX_REASON_LENGTH),
      eventId: event.id,
      requests: new Set(recent.map((entry) => entry.request)).size,
      hadAdminAccess:
        textOf(priorSuccess['adminAccessAt']) !== '' || textOf(evidence['route']) === 'admin',
      queuedAtMs: atMs,
    };
  }
}

function confirmingKind(
  recent: readonly HostileRequest[],
  attackSignatureSeen: boolean,
): string | null {
  const confirmedKinds = recent.filter((entry) => entry.confirmed).flatMap((entry) => entry.kinds);
  const decisive = confirmedKinds.find((kind) => DECISIVE_KINDS.includes(kind));
  if (decisive !== undefined) return decisive;
  // Ten typos and then the right password is a person. It blocks only with a second sign of attack.
  if (confirmedKinds.includes(CREDENTIAL_KIND)) {
    const otherSign = recent.some((entry) => !entry.kinds.includes(CREDENTIAL_KIND));
    if (attackSignatureSeen || otherSign) return CREDENTIAL_KIND;
  }
  const corroborated = confirmedKinds.find((kind) => CORROBORATED_KINDS.includes(kind));
  const distinct = new Set(recent.map((entry) => entry.request)).size;
  return corroborated !== undefined && distinct >= CORROBORATION_MIN_REQUESTS ? corroborated : null;
}
