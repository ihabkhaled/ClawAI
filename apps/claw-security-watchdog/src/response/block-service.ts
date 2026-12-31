import { randomUUID } from 'node:crypto';

import { canonicalHostAddress, parseAddress } from '../ip-intel/ip-address';
import type { OwnWorkLabeller } from '../own-pass/own-work-labeller';
import type { WatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import type { AccountBlockResult, AccountUnblockRequest } from './account-block.client';
import { ACCOUNT_BLOCK_MS, accountsHeldUntil, canUnblock } from './account-hold';
import { AttackConfidence } from './attack-confidence';
import { isInRanges, isNonPublicAddress, type AddressRange } from './protected-addresses';
import {
  ADMIN_PROTECTION_MS,
  BLOCK_DURATION_MS,
  HOUR_MS,
  MANUAL_BLOCK_KIND,
  MAX_ACTIVE_BLOCKS,
  MAX_BLOCKS_PER_HOUR,
  MAX_EVENTS_KEPT_PER_CANDIDATE,
  MAX_PENDING_CANDIDATES,
  MAX_REASON_LENGTH,
  SETTLE_DELAY_MS,
  SKIP_RECORD_REPEAT_MS,
  UNBLOCK_COOLDOWN_MS,
} from './response.constants';
import type {
  AdminAddressStore,
  BlockCandidate,
  BlockRecord,
  BlockStore,
  ManualBlockRequest,
  ManualBlockResult,
  ResponseSettingsStore,
  SkipReason,
} from './response.types';

export interface BlockServiceDeps {
  accessLogPaths: readonly string[];
  store: BlockStore;
  settings: ResponseSettingsStore;
  admins: AdminAddressStore;
  /** False while the admin addresses are not known yet: then nothing is blocked. */
  adminsKnown: () => boolean;
  crawlerRanges: () => Promise<AddressRange[] | null>;
  ownAddresses: () => Promise<Set<string>>;
  /**
   * Blocks the accounts that attacked from a blocked address. Optional: without it only the address
   * is blocked. A throw never stops the address block. Only called when the address will be blocked.
   */
  blockAccounts?: (address: string, kind: string) => Promise<AccountBlockResult>;
  /** Undoes `blockAccounts` for one block. A throw stops the unblock, so it can be tried again. */
  unblockAccounts?: (request: AccountUnblockRequest) => Promise<void>;
  publish: (active: readonly BlockRecord[], now: Date) => Promise<void>;
  /**
   * Names the own-work actor of an event. An address is left alone only when EVERY finding waiting
   * on it is ours. Optional: without it nothing is treated as ours.
   */
  labelOwnWork?: OwnWorkLabeller;
  now?: () => number;
}

/**
 * Turns confirmed attacks into 24-hour blocks (ADR-282). It only ever decides and records; the host
 * helper touches the firewall. Every doubt (a check that cannot be made) means no block. When an
 * address is blocked, the accounts seen on it are banned and signed out by auth-service (ADR-233).
 * It never reads anything an AI model produced.
 */
export class BlockService {
  private readonly confidence: AttackConfidence;
  private readonly pending = new Map<string, PendingBlock>();
  private queue: Promise<unknown> = Promise.resolve();
  private publishFailed = false;

  constructor(private readonly deps: BlockServiceDeps) {
    this.confidence = new AttackConfidence(deps.accessLogPaths);
  }

  /** Event-bus listener: only remembers, so a watcher is never held up. */
  observe(event: WatchdogEvent): void {
    const candidate = this.confidence.observe(event, this.now());
    if (candidate === null) return;
    const waiting = this.pending.get(candidate.address);
    if (waiting !== undefined) {
      // One past the cap, so an over-long run is recognisably not provably ours.
      if (waiting.events.length <= MAX_EVENTS_KEPT_PER_CANDIDATE) waiting.events.push(event);
      return;
    }
    if (this.pending.size >= MAX_PENDING_CANDIDATES) {
      logger.warn('auto-block: too many addresses waiting; this one is not queued');
      return;
    }
    this.pending.set(candidate.address, { candidate, events: [event] });
  }

  /** True while the last attempt to hand the list to the host helper failed. */
  isPublishFailing(): boolean {
    return this.publishFailed;
  }

  /** Expires old blocks, decides the waiting candidates and hands the list to the host helper. */
  tick(): Promise<void> {
    return this.exclusively(async () => {
      const now = this.now();
      await this.deps.store.expireDue(new Date(now));
      for (const { candidate, events } of this.pending.values()) {
        if (now - candidate.queuedAtMs < SETTLE_DELAY_MS) continue;
        this.pending.delete(candidate.address);
        if (await this.isOwnWork(events)) {
          logger.info({ kind: candidate.kind }, 'auto-block: our own work; not blocked');
          continue;
        }
        await this.decide(candidate);
      }
      await this.publish();
    });
  }

  /**
   * Undoes a block: the address, and the accounts and devices blocked with it. Every block of the
   * address that still holds accounts is undone, because an earlier one may be the one that banned
   * them. The accounts go first and a failure there throws with nothing changed here. Null when there
   * is nothing to undo.
   */
  unblock(id: string, userId: string): Promise<BlockRecord | null> {
    return this.exclusively(async () => {
      const now = this.now();
      const target = await this.deps.store.find(id);
      if (target === null || !canUnblock(target, now)) return null;
      const since = new Date(now - ACCOUNT_BLOCK_MS);
      const others = (await this.deps.store.listByAddressSince(target.address, since)).filter(
        (block) => block.id !== id && canUnblock(block, now),
      );
      for (const block of [target, ...others]) await this.unblockAccounts(block, userId, now);
      const lifted = await this.deps.store.lift(id, userId, new Date(now));
      for (const block of others) await this.deps.store.lift(block.id, userId, new Date(now));
      logger.info({ blockId: id, userId }, 'auto-block: unblocked by an admin');
      await this.publish();
      return lifted;
    });
  }

  /**
   * Blocks one address because an admin asked (ADR-336). Every never-block rule and cap still holds;
   * only the pause after an unblock is skipped, because this is again the admin's word. Accounts are
   * not touched, and the block ends after 24 hours like any other. A check that cannot be made throws,
   * so nothing is blocked.
   */
  blockByAdmin(request: ManualBlockRequest): Promise<ManualBlockResult> {
    return this.exclusively(async () => {
      if (parseAddress(request.address) === null) {
        return { ok: false, refusal: 'not-one-address' };
      }
      const address = canonicalHostAddress(request.address);
      if (canonicalHostAddress(request.requesterAddress) === address) {
        return { ok: false, refusal: 'own-request' };
      }
      if ((await this.deps.store.findActiveByAddress(address)) !== null) {
        return { ok: false, refusal: 'already-blocked' };
      }
      const now = this.now();
      const candidate: BlockCandidate = {
        address,
        kind: MANUAL_BLOCK_KIND,
        reason: `by admin ${request.userId}: ${request.reason}`.slice(0, MAX_REASON_LENGTH),
        eventId: `manual:${randomUUID()}`,
        requests: 0,
        hadAdminAccess: false,
        queuedAtMs: now,
      };
      const refusal = await this.refusalFor(candidate, true);
      if (refusal !== null) return { ok: false, refusal };
      const record: BlockRecord = {
        ...baseRecord(candidate, now),
        status: 'active',
        expiresAt: new Date(now + BLOCK_DURATION_MS),
      };
      await this.deps.store.insert(record);
      logger.warn({ userId: request.userId }, 'auto-block: an admin blocked an address for 24 h');
      await this.publish();
      return { ok: true, record };
    });
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** One change at a time, so two ticks can never pass the same cap together. */
  private exclusively<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => null);
    return result;
  }

  /** Any doubt (no labeller, too many findings, a failed lookup) means it is not ours. */
  private async isOwnWork(events: readonly WatchdogEvent[]): Promise<boolean> {
    const label = this.deps.labelOwnWork;
    if (label === undefined || events.length > MAX_EVENTS_KEPT_PER_CANDIDATE) return false;
    for (const event of events) {
      if ((await label(event).catch(() => null)) === null) return false;
    }
    return true;
  }

  private async publish(): Promise<void> {
    try {
      await this.deps.publish(await this.deps.store.listActive(), new Date(this.now()));
      this.publishFailed = false;
    } catch (error) {
      if (!this.publishFailed) {
        logger.error({ error: String(error) }, 'auto-block: the block list could not be written');
      }
      this.publishFailed = true;
    }
  }

  private async decide(candidate: BlockCandidate): Promise<void> {
    try {
      const settings = await this.deps.settings.get();
      if (!settings.enabled) return;
      if ((await this.deps.store.findActiveByAddress(candidate.address)) !== null) return;
      const refusal = await this.refusalFor(candidate);
      if (refusal === null) await this.block(candidate);
      else await this.recordSkip(candidate, refusal);
    } catch (error) {
      logger.warn({ error: String(error) }, 'auto-block: could not decide; nothing was blocked');
    }
  }

  /** Why this address must not be blocked, or null when it may be. */
  private async refusalFor(
    candidate: BlockCandidate,
    askedByAdmin = false,
  ): Promise<SkipReason | null> {
    const { address } = candidate;
    if (isNonPublicAddress(address)) return 'protected-network';
    if ((await this.deps.ownAddresses()).has(address)) return 'own-address';
    const crawlers = await this.deps.crawlerRanges();
    if (crawlers === null) return 'crawler-ranges-unavailable';
    if (isInRanges(address, crawlers)) return 'search-crawler';
    const now = this.now();
    if (candidate.hadAdminAccess) return 'recent-admin';
    if (!this.deps.adminsKnown()) return 'admin-check-unavailable';
    if (await this.deps.admins.seenSince(address, new Date(now - ADMIN_PROTECTION_MS))) {
      return 'recent-admin';
    }
    const cooldownStart = new Date(now - UNBLOCK_COOLDOWN_MS);
    if (!askedByAdmin && (await this.deps.store.wasLiftedSince(address, cooldownStart))) {
      return 'unblocked-by-admin';
    }
    if ((await this.deps.store.countActive()) >= MAX_ACTIVE_BLOCKS) return 'active-cap';
    const lastHour = await this.deps.store.countBlockedSince(new Date(now - HOUR_MS));
    return lastHour >= MAX_BLOCKS_PER_HOUR ? 'hourly-cap' : null;
  }

  private async block(candidate: BlockCandidate): Promise<void> {
    const now = this.now();
    const accounts = await this.blockAccounts(candidate);
    await this.deps.store.insert({
      ...baseRecord(candidate, now),
      status: 'active',
      reason: accountReason(candidate.reason, accounts),
      expiresAt: new Date(now + BLOCK_DURATION_MS),
      accountIds: accounts?.accountIds ?? null,
    });
    logger.warn(
      { kind: candidate.kind, accounts: accounts?.blockedUserIds.length ?? 0 },
      'auto-block: an attacking address is blocked for 24 h',
    );
  }

  /** The accounts the auth-service blocked, or null when that step failed or is not wired. */
  private async blockAccounts(candidate: BlockCandidate): Promise<AccountBlockResult | null> {
    if (this.deps.blockAccounts === undefined) return null;
    try {
      return await this.deps.blockAccounts(candidate.address, candidate.kind);
    } catch (error) {
      logger.warn(
        { error: String(error) },
        'auto-block: the accounts behind an attacking address could not be blocked; the address still is',
      );
      return null;
    }
  }

  private async unblockAccounts(block: BlockRecord, userId: string, now: number): Promise<void> {
    if (this.deps.unblockAccounts === undefined || accountsHeldUntil(block, now) === null) return;
    await this.deps.unblockAccounts({
      ip: block.address,
      blockedAt: block.createdAt,
      actorUserId: userId,
      accountIds: block.accountIds ?? null,
    });
  }

  private async recordSkip(candidate: BlockCandidate, reason: SkipReason): Promise<void> {
    const now = this.now();
    const since = new Date(now - SKIP_RECORD_REPEAT_MS);
    if (await this.deps.store.hasSkipSince(candidate.address, reason, since)) return;
    await this.deps.store.insert({ ...baseRecord(candidate, now), skipReason: reason });
    logger.info({ kind: candidate.kind, reason }, 'auto-block: confirmed attack not blocked');
  }
}

interface PendingBlock {
  candidate: BlockCandidate;
  events: WatchdogEvent[];
}

/** The detector's reason, plus what was done to the accounts behind it when that is known. */
function accountReason(reason: string, accounts: AccountBlockResult | null): string {
  if (accounts === null) return reason;
  return `${reason} | accounts blocked: ${String(accounts.blockedUserIds.length)}, devices blocked: ${String(
    accounts.markedDevices,
  )}`;
}

function baseRecord(candidate: BlockCandidate, now: number): BlockRecord {
  return {
    id: randomUUID(),
    address: candidate.address,
    status: 'skipped',
    kind: candidate.kind,
    reason: candidate.reason,
    eventId: candidate.eventId,
    requests: candidate.requests,
    createdAt: new Date(now),
    expiresAt: null,
    endedAt: null,
    endedByUserId: null,
    skipReason: null,
  };
}
