/**
 * What goes into the hash chain: every stored `WatchdogEvent` (recorded batch by batch through
 * the event bus, so no watcher has to remember to do it) and, for whoever wires auto-action's
 * repository, every `watchdog_actions` entry.
 *
 * An event is chained as its identifiers plus a SHA-256 of its content, never the content itself:
 * the chain stays small, holds nothing sensitive, and every value in it survives a Mongo round
 * trip unchanged (attacker text with broken characters, or an `undefined`, would otherwise hash
 * differently when read back and look like tampering).
 */

import { createHash } from 'node:crypto';

import type { AutoActionsRepository } from '../auto-action/watchdog-actions-repository';
import { onWatchdogEventsPersisted } from '../shared/event-bus';
import type { ChainWriter } from './chain-writer';
import { stableStringify, type HashChainStore } from './hash-chain';
import type { AutoActionAuditRecord, HashChainEntry, WatchdogEvent } from './types';

const MAX_FIELD_LENGTH = 128;

function plainText(value: unknown): string {
  return Buffer.from(String(value).slice(0, MAX_FIELD_LENGTH), 'utf8').toString('utf8');
}

function digestOf(event: WatchdogEvent): string {
  try {
    const { id, domain, severity, source, detectedAt, summary, rawEvidence } = event;
    return createHash('sha256')
      .update(stableStringify({ id, domain, severity, source, detectedAt, summary, rawEvidence }))
      .digest('hex');
  } catch {
    // Content that cannot be written as JSON must not keep the event out of the chain.
    return 'unavailable';
  }
}

export function toChainPayload(event: WatchdogEvent): Record<string, unknown> {
  return {
    eventId: plainText(event.id),
    domain: plainText(event.domain),
    severity: plainText(event.severity),
    detectedAt: plainText(event.detectedAt),
    digest: digestOf(event),
  };
}

/** Chains every event from now on, right after it is stored. Returns a stop function. */
export function recordStoredEventsInChain(writer: ChainWriter): () => void {
  return onWatchdogEventsPersisted((events) =>
    writer.append('watchdog-event', events.map(toChainPayload)),
  );
}

/** Appends one `watchdog_actions` audit record (`auto-action/watchdog-actions-repository.ts`) to the chain. */
export async function appendWatchdogActionEntry(
  store: HashChainStore,
  action: AutoActionAuditRecord,
): Promise<HashChainEntry> {
  return store.appendEntry('watchdog-action', actionToPayload(action), action.decidedAt);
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

/**
 * Chains the full audit record as-is: it is already the real
 * `watchdog_actions` schema, so there is nothing to shape down. `Date`
 * fields ride through untouched — `stableStringify` (`hash-chain.ts`)
 * normalizes any `Date` it finds when hashing.
 */
function actionToPayload(action: AutoActionAuditRecord): Record<string, unknown> {
  return { ...action };
}
