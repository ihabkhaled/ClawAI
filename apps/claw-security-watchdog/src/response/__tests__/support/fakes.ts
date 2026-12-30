import type { WatchdogEvent } from '../../../shared/event-bus';
import type {
  AdminAddressStore,
  AutoBlockSettings,
  BlockRecord,
  BlockStore,
  ResponseSettingsStore,
  SkipReason,
} from '../../response.types';

export const ACCESS_LOG = '/var/log/claw-nginx/access.log';
/** A public address nobody here owns; documentation ranges count as protected, so they cannot be used. */
export const ATTACKER = '11.22.33.44';

export function webEvent(
  overrides: {
    source?: string;
    kind?: string;
    severity?: WatchdogEvent['severity'];
    path?: string;
    filePath?: string;
    domain?: WatchdogEvent['domain'];
    evidence?: Record<string, unknown>;
  } = {},
): WatchdogEvent {
  const path = overrides.path ?? '/.env';
  return {
    id: `event-${Math.random()}`,
    domain: overrides.domain ?? 'log',
    severity: overrides.severity ?? 'confirmed-threat',
    source: overrides.source ?? ATTACKER,
    detectedAt: new Date().toISOString(),
    summary: `finding about ${path}`,
    rawEvidence: {
      filePath: overrides.filePath ?? ACCESS_LOG,
      kind: overrides.kind ?? 'attack-served',
      evidence: { method: 'GET', path, ...overrides.evidence },
    },
  };
}

export class FakeBlockStore implements BlockStore {
  records: BlockRecord[] = [];

  async ensureIndexes(): Promise<void> {}

  async insert(record: BlockRecord): Promise<void> {
    this.records.push({ ...record });
  }

  async findActiveByAddress(address: string): Promise<BlockRecord | null> {
    return this.active().find((record) => record.address === address) ?? null;
  }

  async listActive(): Promise<BlockRecord[]> {
    return this.active();
  }

  async list(limit: number): Promise<BlockRecord[]> {
    return [...this.records].reverse().slice(0, limit);
  }

  async find(id: string): Promise<BlockRecord | null> {
    return this.records.find((record) => record.id === id) ?? null;
  }

  async listByAddressSince(address: string, since: Date): Promise<BlockRecord[]> {
    return this.records.filter((r) => r.address === address && r.createdAt >= since);
  }

  async countActive(): Promise<number> {
    return this.active().length;
  }

  async countBlockedSince(since: Date): Promise<number> {
    return this.records.filter((r) => r.status !== 'skipped' && r.createdAt >= since).length;
  }

  async wasLiftedSince(address: string, since: Date): Promise<boolean> {
    return this.records.some(
      (r) =>
        r.address === address && r.status === 'lifted' && r.endedAt !== null && r.endedAt >= since,
    );
  }

  async hasSkipSince(address: string, reason: SkipReason, since: Date): Promise<boolean> {
    return this.records.some(
      (r) => r.address === address && r.skipReason === reason && r.createdAt >= since,
    );
  }

  async expireDue(now: Date): Promise<number> {
    const due = this.active().filter((r) => r.expiresAt !== null && r.expiresAt <= now);
    for (const record of due) Object.assign(record, { status: 'expired', endedAt: now });
    return due.length;
  }

  async lift(id: string, userId: string, now: Date): Promise<BlockRecord | null> {
    const record = this.records.find(
      (r) => r.id === id && (r.status === 'active' || r.status === 'expired'),
    );
    if (record === undefined) return null;
    Object.assign(record, { status: 'lifted', endedAt: now, endedByUserId: userId });
    return record;
  }

  active(): BlockRecord[] {
    return this.records.filter((record) => record.status === 'active');
  }
}

export class FakeSettingsStore implements ResponseSettingsStore {
  value: AutoBlockSettings = { enabled: true, updatedAt: null, updatedByUserId: null };

  async get(): Promise<AutoBlockSettings> {
    return this.value;
  }

  async setEnabled(enabled: boolean, userId: string, now: Date): Promise<AutoBlockSettings> {
    this.value = { enabled, updatedAt: now, updatedByUserId: userId };
    return this.value;
  }
}

export class FakeAdminStore implements AdminAddressStore {
  seen = new Map<string, Date>();
  failing = false;

  async ensureIndexes(): Promise<void> {}

  async record(address: string, at: Date): Promise<void> {
    if (this.failing) throw new Error('database down');
    this.seen.set(address, at);
  }

  async seenSince(address: string, since: Date): Promise<boolean> {
    if (this.failing) throw new Error('database down');
    const at = this.seen.get(address);
    return at !== undefined && at >= since;
  }
}
