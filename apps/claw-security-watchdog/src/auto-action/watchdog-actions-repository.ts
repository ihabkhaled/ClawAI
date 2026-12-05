/**
 * Persistence ports used by the auto-action module, plus in-memory
 * implementations for tests/dry-run review. A real Mongo-backed
 * implementation (the `watchdog_actions` / `watchdog_events` collections)
 * is infra wiring that belongs with whoever lands this service's DB
 * connection — these interfaces are the contract it must satisfy; nothing
 * above them needs to change once it does.
 */
import type { AutoActionType } from './action-catalog';
import type { WatchdogEventRecord } from './types';

export type AutoActionAuditStatus =
  /** WATCHDOG_AUTO_ACTION_ENABLED is false: decision logic ran, nothing real happened. */
  | 'dry-run'
  /** A real action was executed against the injected backend. */
  | 'executed'
  /** The real action's undo fired successfully after its bounded window. */
  | 'undo-executed'
  /** The real action's undo failed; requires operator attention (an action is still "live"). */
  | 'undo-failed'
  /** The backend call itself threw; no action was actually taken. */
  | 'execution-failed'
  /** `proposedAction` was missing, or named a type outside the closed enum. */
  | 'rejected-not-whitelisted'
  /** Confidence and/or cross-watcher correlation guard did not clear the bar. */
  | 'rejected-guard-failed';

/**
 * One row of the `watchdog_actions` audit log. Append-only by design: a
 * dry-run decision, a real execution, and its eventual undo are each their
 * own record (linked by `findingId`/`actionId`), never an in-place mutation
 * — so the collection is always a complete, tamper-evident history of every
 * decision this module ever made, not just the current state.
 */
export interface AutoActionAuditRecord {
  /** Unique id for this specific decision/outcome record. */
  id: string;
  /** Groups every record (decision, execution, undo) that stem from one action decision. */
  actionId: string;
  findingId: string;
  domain: string;
  source: string;
  actionType: AutoActionType;
  target: string;
  confidence: number;
  correlatedDomains: string[];
  correlatedEventIds: string[];
  decidedAt: Date;
  dryRun: boolean;
  status: AutoActionAuditStatus;
  /** Full justification: why this finding, these correlated events, this action, this undo time. */
  justification: string;
  undoAfterMs: number;
  undoScheduledAt: Date | null;
  undoExecutedAt: Date | null;
  error?: string;
}

export interface AutoActionsRepository {
  insert(record: AutoActionAuditRecord): Promise<void>;
}

export interface WatchdogEventsRepository {
  /** Returns events for `source` with `detectedAt` in `[windowStart, now]`, for correlation checks. */
  findRecentBySource(source: string, windowStart: Date, now: Date): Promise<WatchdogEventRecord[]>;
}

/** In-memory `AutoActionsRepository`, append-only, for tests and local dry-run review. */
export class InMemoryAutoActionsRepository implements AutoActionsRepository {
  readonly records: AutoActionAuditRecord[] = [];

  async insert(record: AutoActionAuditRecord): Promise<void> {
    this.records.push(record);
  }
}

/** In-memory `WatchdogEventsRepository` backed by a fixed list, for tests. */
export class InMemoryWatchdogEventsRepository implements WatchdogEventsRepository {
  constructor(private readonly events: WatchdogEventRecord[] = []) {}

  async findRecentBySource(
    source: string,
    windowStart: Date,
    now: Date,
  ): Promise<WatchdogEventRecord[]> {
    return this.events.filter(
      (event) =>
        event.source === source &&
        event.detectedAt.getTime() >= windowStart.getTime() &&
        event.detectedAt.getTime() <= now.getTime(),
    );
  }

  addEvent(event: WatchdogEventRecord): void {
    this.events.push(event);
  }
}
