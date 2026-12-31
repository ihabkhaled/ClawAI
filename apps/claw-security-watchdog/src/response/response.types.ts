/** Why a confirmed attack did NOT lead to a block. Shown in the dashboard. */
export const SKIP_REASONS = [
  'protected-network',
  'own-address',
  'search-crawler',
  'crawler-ranges-unavailable',
  'recent-admin',
  'admin-check-unavailable',
  'unblocked-by-admin',
  'active-cap',
  'hourly-cap',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export type BlockStatus = 'active' | 'lifted' | 'expired' | 'skipped';

/** One decision about one address. `skipped` rows record a confirmed attack that was not blocked. */
export interface BlockRecord {
  id: string;
  address: string;
  status: BlockStatus;
  /** The detector kind that confirmed the attack. */
  kind: string;
  /** The finding's summary (already redacted and capped by the detector). */
  reason: string;
  eventId: string;
  /** Distinct hostile requests seen from the address when it was decided. */
  requests: number;
  createdAt: Date;
  expiresAt: Date | null;
  endedAt: Date | null;
  endedByUserId: string | null;
  skipReason: SkipReason | null;
  /**
   * The accounts blocked with the address, for the undo. Empty: none. Null or absent (a row from
   * before 2026-12-30): not known.
   */
  accountIds?: string[] | null;
}

export interface BlockStore {
  ensureIndexes(): Promise<void>;
  insert(record: BlockRecord): Promise<void>;
  findActiveByAddress(address: string): Promise<BlockRecord | null>;
  find(id: string): Promise<BlockRecord | null>;
  listByAddressSince(address: string, since: Date): Promise<BlockRecord[]>;
  listActive(): Promise<BlockRecord[]>;
  list(limit: number): Promise<BlockRecord[]>;
  countActive(): Promise<number>;
  /** Blocks really made since `since` (skipped rows never count). */
  countBlockedSince(since: Date): Promise<number>;
  wasLiftedSince(address: string, since: Date): Promise<boolean>;
  hasSkipSince(address: string, reason: SkipReason, since: Date): Promise<boolean>;
  expireDue(now: Date): Promise<number>;
  /** Null when there is no active or expired block with that id. */
  lift(id: string, userId: string, now: Date): Promise<BlockRecord | null>;
}

export interface AutoBlockSettings {
  enabled: boolean;
  updatedAt: Date | null;
  updatedByUserId: string | null;
}

export interface ResponseSettingsStore {
  get(): Promise<AutoBlockSettings>;
  setEnabled(enabled: boolean, userId: string, now: Date): Promise<AutoBlockSettings>;
}

export interface AdminAddressStore {
  ensureIndexes(): Promise<void>;
  record(address: string, at: Date): Promise<void>;
  seenSince(address: string, since: Date): Promise<boolean>;
}

/** A confirmed attack waiting to be decided. */
export interface BlockCandidate {
  address: string;
  kind: string;
  reason: string;
  eventId: string;
  requests: number;
  /** The log watcher itself saw this address use the admin API. */
  hadAdminAccess: boolean;
  queuedAtMs: number;
}

/** An address an admin wants blocked now. */
export interface ManualBlockRequest {
  address: string;
  reason: string;
  userId: string;
  /** Where the request came from: an admin can never block their own connection. */
  requesterAddress: string;
}

/** Why a hand-made block was not placed. */
export type ManualBlockRefusal = SkipReason | 'not-one-address' | 'own-request' | 'already-blocked';

export type ManualBlockResult =
  { ok: true; record: BlockRecord } | { ok: false; refusal: ManualBlockRefusal };

export type BlockerState = 'ok' | 'missing' | 'stale' | 'jail-missing' | 'failing';

export interface BlockerStatus {
  state: BlockerState;
  checkedAt: string | null;
  /** Addresses the host helper reports as banned right now. */
  applied: string[];
  /** Addresses the helper refused, with its reason. */
  refused: { address: string; reason: string }[];
  ownAddresses: string[];
}
