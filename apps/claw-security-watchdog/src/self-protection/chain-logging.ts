/**
 * Typed convenience wrappers around {@link HashChainStore} for the two kinds
 * of record this service must chain: every `WatchdogEvent` (from
 * `shared/event-bus.ts`) and every `watchdog_actions` entry (from
 * `auto-action/`). Keeping the typed `payload` shaping here means callers
 * elsewhere never have to know the chain's on-disk `Record<string, unknown>`
 * representation.
 *
 * `shared/event-bus.ts` is push-only (`emitWatchdogEvent` persists to Mongo
 * directly; there is no subscribe/listener hook to tap into), so this module
 * cannot auto-wire itself to every event the way a pub/sub bus would allow.
 * {@link emitAndChainWatchdogEvent} is the drop-in replacement for a direct
 * `emitWatchdogEvent` call wherever a watcher also wants its events chained.
 */

import { emitWatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import type { AutoActionsRepository } from '../auto-action/watchdog-actions-repository';
import type { HashChainStore } from './hash-chain';
import type { AutoActionAuditRecord, HashChainEntry, WatchdogEvent } from './types';

/** Appends one `WatchdogEvent` to the chain. */
export async function appendWatchdogEventEntry(
  store: HashChainStore,
  event: WatchdogEvent,
): Promise<HashChainEntry> {
  return store.appendEntry('watchdog-event', eventToPayload(event), new Date(event.detectedAt));
}

/** Appends one `watchdog_actions` audit record (`auto-action/watchdog-actions-repository.ts`) to the chain. */
export async function appendWatchdogActionEntry(
  store: HashChainStore,
  action: AutoActionAuditRecord,
): Promise<HashChainEntry> {
  return store.appendEntry('watchdog-action', actionToPayload(action), action.decidedAt);
}

/**
 * Emits `event` on the shared event bus (unchanged behavior for every
 * existing caller of `emitWatchdogEvent`) *and* appends it to the
 * tamper-evident chain. Never throws and never blocks the caller on the
 * chain write — same "a watcher's hot path must never stall on I/O"
 * contract `emitWatchdogEvent` itself documents — a failed chain append is
 * logged, not propagated.
 */
export function emitAndChainWatchdogEvent(store: HashChainStore, event: WatchdogEvent): void {
  emitWatchdogEvent(event);
  void appendWatchdogEventEntry(store, event).catch((error: unknown) => {
    logger.error(
      { error: describeError(error), eventId: event.id, domain: event.domain },
      'failed to append watchdog event to the tamper-evident log chain',
    );
  });
}

/**
 * Decorator around a real `AutoActionsRepository`: every `insert` call
 * writes to the wrapped repository (unchanged behavior for auto-action)
 * *and* appends the same record to the hash chain, so "every
 * `watchdog_actions` entry gets appended" holds without auto-action's own
 * code needing to know the chain exists. Whoever wires up auto-action's
 * real Mongo-backed repository should wrap it in this before injecting it
 * into `AutoActionExecutor`.
 */
export class ChainedAutoActionsRepository implements AutoActionsRepository {
  constructor(
    private readonly inner: AutoActionsRepository,
    private readonly chainStore: HashChainStore,
  ) {}

  async insert(record: AutoActionAuditRecord): Promise<void> {
    await this.inner.insert(record);
    await appendWatchdogActionEntry(this.chainStore, record);
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function eventToPayload(event: WatchdogEvent): Record<string, unknown> {
  return {
    id: event.id,
    domain: event.domain,
    severity: event.severity,
    source: event.source,
    detectedAt: event.detectedAt,
    summary: event.summary,
    rawEvidence: event.rawEvidence,
  };
}

/**
 * Chains the full audit record as-is: it is already the real
 * `watchdog_actions` schema, so there is nothing to shape down. `Date`
 * fields ride through untouched — `stableStringify` (`hash-chain.ts`)
 * normalizes any `Date` it finds when hashing.
 */
function actionToPayload(action: AutoActionAuditRecord): Record<string, unknown> {
  return { ...action };
}
