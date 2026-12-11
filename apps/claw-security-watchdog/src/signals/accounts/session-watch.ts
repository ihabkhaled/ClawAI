/**
 * A signed-in session is one login. When it is next used from somewhere else, say what changed:
 * the program (browser or system, versions ignored), the country (from auth-service's offline lookup)
 * or the address. An address alone is only recorded, because phones change address all day.
 */
import { isPrivateNetworkAddress } from '../../watchers/network/net-utils';
import type { DetectorFinding } from '../../watchers/log/types';
import { SIGNAL_KINDS } from '../signals.constants';
import type { AuthActivityEntry, AuthOrigin } from './auth-activity.types';

export type SessionChangeType = 'address' | 'country' | 'userAgent';

export interface SessionChange {
  at: Date;
  account: string;
  sessionId: string;
  client: string | null;
  changes: SessionChangeType[];
  from: AuthOrigin;
  to: AuthOrigin;
  alerted: boolean;
}

export interface SessionOriginStore {
  load(sessionId: string): Promise<AuthOrigin | null>;
  save(sessionId: string, origin: AuthOrigin, at: Date): Promise<void>;
  addChange(change: SessionChange): Promise<void>;
}

const withoutVersion = (name: string | null): string =>
  (name ?? '')
    .replaceAll(/[\d._]+/g, '')
    .trim()
    .toLowerCase();

/** Which program, with every version number removed, so an update is not a change. */
function programOf(origin: AuthOrigin): string {
  const named = `${withoutVersion(origin.browser)}|${withoutVersion(origin.os)}`;
  return named === '|' ? withoutVersion(origin.userAgent) : named;
}

export function sessionChanges(before: AuthOrigin, after: AuthOrigin): SessionChangeType[] {
  const changes: SessionChangeType[] = [];
  if (before.ipAddress && after.ipAddress && before.ipAddress !== after.ipAddress) {
    changes.push('address');
  }
  if (before.countryCode && after.countryCode && before.countryCode !== after.countryCode) {
    changes.push('country');
  }
  if (before.userAgent && after.userAgent && programOf(before) !== programOf(after)) {
    changes.push('userAgent');
  }
  return changes;
}

/** null = recorded only, no alert. */
export function sessionChangeSeverity(
  changes: readonly SessionChangeType[],
): DetectorFinding['severity'] | null {
  const program = changes.includes('userAgent');
  const place = changes.includes('address') || changes.includes('country');
  if (program && place) return 'confirmed-threat';
  return program || changes.includes('country') ? 'suspicious' : null;
}

const CHANGE_NAMES: Readonly<Record<SessionChangeType, string>> = {
  address: 'address',
  country: 'country',
  userAgent: 'browser or system',
};

const originOf = (entry: AuthOrigin): AuthOrigin => ({
  ipAddress: entry.ipAddress,
  countryCode: entry.countryCode,
  userAgent: entry.userAgent,
  os: entry.os,
  browser: entry.browser,
});

export class SessionWatch {
  constructor(private readonly store: SessionOriginStore) {}

  async observe(entry: AuthActivityEntry): Promise<DetectorFinding | null> {
    const { sessionId } = entry;
    if (entry.type !== 'session-refresh' || sessionId === null) return null;
    // A private address is our own network, not the person: it says nothing about where they are.
    if (entry.ipAddress !== null && isPrivateNetworkAddress(entry.ipAddress)) return null;
    const at = new Date(entry.at);
    const before = (await this.store.load(sessionId)) ?? entry.start;
    const after = originOf(entry);
    await this.store.save(sessionId, after, at);
    if (before === null) return null;
    const changes = sessionChanges(before, after);
    if (changes.length === 0) return null;
    const severity = sessionChangeSeverity(changes);
    await this.store.addChange({
      at,
      account: entry.account,
      sessionId,
      client: entry.client,
      changes,
      from: originOf(before),
      to: after,
      alerted: severity !== null,
    });
    if (severity === null) return null;
    // eslint-disable-next-line security/detect-object-injection -- `change` is one of three literals.
    const what = changes.map((change) => CHANGE_NAMES[change]).join(', ');
    return {
      severity,
      kind: SIGNAL_KINDS.SESSION_CHANGED,
      source: `account:${entry.account}`,
      summary: `A signed-in session of ${entry.account} changed its ${what}`,
      evidence: {
        account: entry.account,
        changes,
        fromAddress: before.ipAddress,
        toAddress: after.ipAddress,
        fromCountry: before.countryCode,
        toCountry: after.countryCode,
        fromProgram: [before.browser, before.os].filter(Boolean).join(' on '),
        toProgram: [after.browser, after.os].filter(Boolean).join(' on '),
      },
    };
  }
}
