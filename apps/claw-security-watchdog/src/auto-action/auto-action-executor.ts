/**
 * AutoActionExecutor — the one piece of this service allowed to turn an AI
 * verdict into a real, live side effect.
 *
 * Threat model: assume an attacker can shape events fed into the watchdog
 * (forged log lines, crafted network traffic, a manipulated finding) and is
 * specifically trying to get this executor to act against an innocent
 * target — e.g. ban a legitimate admin IP, or disable a healthy service's
 * API key. The defenses, in the order they're applied:
 *
 *  1. Only findings with `recommendedAction: 'auto-act'` are considered at
 *     all (defensive re-check; callers are expected to query Mongo for
 *     exactly this).
 *  2. The proposed action must name a type in the closed
 *     {@link AutoActionType} enum with a plausible target for that type
 *     ("whitelist enforcement") — there is no generic/arbitrary action path.
 *  3. The finding must clear {@link checkAutoActionGuard}: confidence >= 0.9
 *     AND at least 2 independent watcher domains correlate on the same
 *     source within a short window, checked against real recent
 *     `watchdog_events` — not trusted at face value from the finding alone.
 *  4. Even after clearing 1–3, nothing real happens unless
 *     `WATCHDOG_AUTO_ACTION_ENABLED` is `true`; otherwise the full decision
 *     is logged with `dryRun: true` and no backend call is made.
 *  5. Every real action is scoped to exactly one target and is
 *     automatically undone after a bounded window (see `action-catalog.ts`)
 *     — nothing here is ever permanent.
 *  6. Every outcome — dry-run, rejected, executed, undone, failed — is
 *     written to the audit log with full justification.
 */
import { randomUUID } from 'node:crypto';
import type { AutoActionBackend } from './action-backend';
import { getAutoActionCatalogEntry, isPlausibleTarget } from './action-catalog';
import { checkAutoActionGuard, DEFAULT_CORRELATION_WINDOW_MS } from './confidence-guard';
import { TimeoutScheduler, type Scheduler } from './undo-scheduler';
import type { WatchdogFindingDocument } from './types';
import type {
  AutoActionAuditRecord,
  AutoActionsRepository,
  WatchdogEventsRepository,
} from './watchdog-actions-repository';
import { WATCHDOG_AUTO_ACTION_ENABLED } from '../shared/feature-flags';

export interface AutoActionExecutorDeps {
  backend: AutoActionBackend;
  actionsRepository: AutoActionsRepository;
  eventsRepository: WatchdogEventsRepository;
  scheduler?: Scheduler;
  /** Correlation lookback window; defaults to {@link DEFAULT_CORRELATION_WINDOW_MS}. */
  correlationWindowMs?: number;
  /**
   * Overrides the live `WATCHDOG_AUTO_ACTION_ENABLED` flag — tests only.
   * Leave unset in production code paths so the real, operator-controlled
   * flag always governs whether a real action can ever run.
   */
  autoActionEnabledOverride?: boolean;
  /** Clock seam for tests. Defaults to `() => new Date()`. */
  now?: () => Date;
}

export class AutoActionExecutor {
  private readonly backend: AutoActionBackend;
  private readonly actionsRepository: AutoActionsRepository;
  private readonly eventsRepository: WatchdogEventsRepository;
  private readonly scheduler: Scheduler;
  private readonly correlationWindowMs: number;
  private readonly autoActionEnabledOverride: boolean | undefined;
  private readonly now: () => Date;

  constructor(deps: AutoActionExecutorDeps) {
    this.backend = deps.backend;
    this.actionsRepository = deps.actionsRepository;
    this.eventsRepository = deps.eventsRepository;
    this.scheduler = deps.scheduler ?? new TimeoutScheduler();
    this.correlationWindowMs = deps.correlationWindowMs ?? DEFAULT_CORRELATION_WINDOW_MS;
    this.autoActionEnabledOverride = deps.autoActionEnabledOverride;
    this.now = deps.now ?? (() => new Date());
  }

  /** Whether a real (non-dry-run) action is currently permitted. */
  private isAutoActionEnabled(): boolean {
    return this.autoActionEnabledOverride ?? WATCHDOG_AUTO_ACTION_ENABLED;
  }

  /** Processes every finding, in order. One finding's failure never aborts the batch. */
  async processAll(findings: readonly WatchdogFindingDocument[]): Promise<AutoActionAuditRecord[]> {
    const results: AutoActionAuditRecord[] = [];
    for (const finding of findings) {
      results.push(await this.process(finding));
    }
    return results;
  }

  /**
   * Processes a single finding. Always resolves (never throws) — every
   * possible outcome, including rejection and backend failure, is captured
   * as an {@link AutoActionAuditRecord} rather than an unhandled error, so a
   * batch job calling this can never lose audit coverage of a finding it
   * attempted.
   */
  async process(finding: WatchdogFindingDocument): Promise<AutoActionAuditRecord> {
    if (finding.recommendedAction !== 'auto-act') {
      throw new Error(
        `AutoActionExecutor.process called with recommendedAction "${finding.recommendedAction}"; ` +
          `callers must only pass findings with recommendedAction: 'auto-act'.`,
      );
    }

    const now = this.now();
    const actionId = randomUUID();

    // --- 1. Whitelist enforcement -----------------------------------------
    const proposed = finding.proposedAction;
    const catalogEntry = proposed ? getAutoActionCatalogEntry(proposed.type) : undefined;
    const targetIsPlausible =
      catalogEntry !== undefined && proposed !== undefined
        ? isPlausibleTarget(catalogEntry.targetKind, proposed.target)
        : false;

    if (!proposed || !catalogEntry || !targetIsPlausible) {
      let reason: string;
      if (!proposed) {
        reason = 'finding has recommendedAction "auto-act" but no proposedAction';
      } else if (!catalogEntry) {
        reason = `proposedAction.type "${String(proposed.type)}" is not in the AutoActionType whitelist`;
      } else {
        reason = `proposedAction.target "${proposed.target}" is not a plausible ${catalogEntry?.targetKind} value`;
      }

      return this.audit({
        actionId,
        finding,
        now,
        actionType: (proposed?.type as AutoActionAuditRecord['actionType']) ?? ('unknown' as never),
        target: proposed?.target ?? '',
        confidence: finding.confidence,
        correlatedDomains: [],
        correlatedEventIds: [],
        dryRun: !this.isAutoActionEnabled(),
        status: 'rejected-not-whitelisted',
        justification: `Rejected: ${reason}. No action was taken and the action backend was never called.`,
        undoAfterMs: 0,
        undoScheduledAt: null,
      });
    }

    // --- 2. Confidence + cross-watcher correlation guard -------------------
    const windowStart = new Date(now.getTime() - this.correlationWindowMs);
    const recentEvents = await this.eventsRepository.findRecentBySource(
      finding.source,
      windowStart,
      now,
    );
    const guard = checkAutoActionGuard({
      finding,
      recentEvents,
      now,
      correlationWindowMs: this.correlationWindowMs,
    });

    if (!guard.passed) {
      return this.audit({
        actionId,
        finding,
        now,
        actionType: proposed.type,
        target: proposed.target,
        confidence: finding.confidence,
        correlatedDomains: guard.correlatedDomains,
        correlatedEventIds: guard.correlatedEventIds,
        dryRun: !this.isAutoActionEnabled(),
        status: 'rejected-guard-failed',
        justification:
          `Rejected: ${guard.reason}. This finding should be downgraded to an alert, ` +
          `never a real action, until it is independently corroborated.`,
        undoAfterMs: 0,
        undoScheduledAt: null,
      });
    }

    // --- 3. Dry-run gate -----------------------------------------------------
    const dryRun = !this.isAutoActionEnabled();
    const justification = `Finding ${finding.id} (domain=${finding.domain}, source=${finding.source}, confidence=${finding.confidence}) corroborated by domains [${guard.correlatedDomains.join(', ')}] via events [${guard.correlatedEventIds.join(', ')}]. Chosen action: ${catalogEntry.description} Undo after ${catalogEntry.undoAfterMs}ms: ${catalogEntry.undoDescription}${dryRun ? ' (DRY RUN — WATCHDOG_AUTO_ACTION_ENABLED is false; no real action was taken.)' : ''}`;

    if (dryRun) {
      return this.audit({
        actionId,
        finding,
        now,
        actionType: proposed.type,
        target: proposed.target,
        confidence: finding.confidence,
        correlatedDomains: guard.correlatedDomains,
        correlatedEventIds: guard.correlatedEventIds,
        dryRun: true,
        status: 'dry-run',
        justification,
        undoAfterMs: catalogEntry.undoAfterMs,
        undoScheduledAt: null,
      });
    }

    // --- 4. Execute the real, bounded, reversible action --------------------
    try {
      await this.executeAction(proposed.type, proposed.target);
    } catch (error) {
      return this.audit({
        actionId,
        finding,
        now,
        actionType: proposed.type,
        target: proposed.target,
        confidence: finding.confidence,
        correlatedDomains: guard.correlatedDomains,
        correlatedEventIds: guard.correlatedEventIds,
        dryRun: false,
        status: 'execution-failed',
        justification: `${justification} Execution FAILED: no undo was scheduled because nothing took effect.`,
        undoAfterMs: catalogEntry.undoAfterMs,
        undoScheduledAt: null,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    const undoScheduledAt = new Date(now.getTime() + catalogEntry.undoAfterMs);
    this.scheduler.schedule(
      () => this.undo(actionId, finding, proposed, now),
      catalogEntry.undoAfterMs,
    );

    return this.audit({
      actionId,
      finding,
      now,
      actionType: proposed.type,
      target: proposed.target,
      confidence: finding.confidence,
      correlatedDomains: guard.correlatedDomains,
      correlatedEventIds: guard.correlatedEventIds,
      dryRun: false,
      status: 'executed',
      justification,
      undoAfterMs: catalogEntry.undoAfterMs,
      undoScheduledAt,
    });
  }

  private async executeAction(
    type: NonNullable<WatchdogFindingDocument['proposedAction']>['type'],
    target: string,
  ): Promise<void> {
    const entry = getAutoActionCatalogEntry(type);
    /* istanbul ignore next -- defensive: process() never reaches here with an unwhitelisted type */
    if (!entry)
      throw new Error(
        `Unreachable: executeAction called with non-whitelisted type "${String(type)}"`,
      );

    switch (entry.targetKind) {
      case 'source-ip':
        await this.backend.rateLimitSourceIp(target);
        return;
      case 'api-key-id':
        await this.backend.disableApiKey(target);
        return;
      /* istanbul ignore next -- exhaustiveness guard against a future catalog entry missing a case here */
      default: {
        const _exhaustive: never = entry.targetKind;
        throw new Error(`Unhandled target kind: ${String(_exhaustive)}`);
      }
    }
  }

  private async undoAction(
    type: NonNullable<WatchdogFindingDocument['proposedAction']>['type'],
    target: string,
  ): Promise<void> {
    const entry = getAutoActionCatalogEntry(type);
    /* istanbul ignore next -- defensive, same as executeAction */
    if (!entry)
      throw new Error(`Unreachable: undoAction called with non-whitelisted type "${String(type)}"`);

    switch (entry.targetKind) {
      case 'source-ip':
        await this.backend.removeSourceIpRateLimit(target);
        return;
      case 'api-key-id':
        await this.backend.enableApiKey(target);
        return;
      /* istanbul ignore next */
      default: {
        const _exhaustive: never = entry.targetKind;
        throw new Error(`Unhandled target kind: ${String(_exhaustive)}`);
      }
    }
  }

  private async undo(
    actionId: string,
    finding: WatchdogFindingDocument,
    proposed: NonNullable<WatchdogFindingDocument['proposedAction']>,
    decidedAt: Date,
  ): Promise<void> {
    const catalogEntry = getAutoActionCatalogEntry(proposed.type);
    /* istanbul ignore next -- defensive */
    if (!catalogEntry) return;

    const undoNow = this.now();
    try {
      await this.undoAction(proposed.type, proposed.target);
      await this.actionsRepository.insert({
        id: randomUUID(),
        actionId,
        findingId: finding.id,
        domain: finding.domain,
        source: finding.source,
        actionType: proposed.type,
        target: proposed.target,
        confidence: finding.confidence,
        correlatedDomains: [],
        correlatedEventIds: [],
        decidedAt,
        dryRun: false,
        status: 'undo-executed',
        justification: `Automatic undo for action ${actionId} (${catalogEntry.undoDescription}) fired on schedule.`,
        undoAfterMs: catalogEntry.undoAfterMs,
        undoScheduledAt: null,
        undoExecutedAt: undoNow,
      });
    } catch (error) {
      await this.actionsRepository.insert({
        id: randomUUID(),
        actionId,
        findingId: finding.id,
        domain: finding.domain,
        source: finding.source,
        actionType: proposed.type,
        target: proposed.target,
        confidence: finding.confidence,
        correlatedDomains: [],
        correlatedEventIds: [],
        decidedAt,
        dryRun: false,
        status: 'undo-failed',
        justification:
          `Automatic undo for action ${actionId} (${catalogEntry.undoDescription}) FAILED — ` +
          `this target may still be in its acted-upon state and needs operator attention.`,
        undoAfterMs: catalogEntry.undoAfterMs,
        undoScheduledAt: null,
        undoExecutedAt: undoNow,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async audit(input: {
    actionId: string;
    finding: WatchdogFindingDocument;
    now: Date;
    actionType: AutoActionAuditRecord['actionType'];
    target: string;
    confidence: number;
    correlatedDomains: string[];
    correlatedEventIds: string[];
    dryRun: boolean;
    status: AutoActionAuditRecord['status'];
    justification: string;
    undoAfterMs: number;
    undoScheduledAt: Date | null;
    error?: string;
  }): Promise<AutoActionAuditRecord> {
    const record: AutoActionAuditRecord = {
      id: randomUUID(),
      actionId: input.actionId,
      findingId: input.finding.id,
      domain: input.finding.domain,
      source: input.finding.source,
      actionType: input.actionType,
      target: input.target,
      confidence: input.confidence,
      correlatedDomains: input.correlatedDomains,
      correlatedEventIds: input.correlatedEventIds,
      decidedAt: input.now,
      dryRun: input.dryRun,
      status: input.status,
      justification: input.justification,
      undoAfterMs: input.undoAfterMs,
      undoScheduledAt: input.undoScheduledAt,
      undoExecutedAt: null,
      ...(input.error !== undefined ? { error: input.error } : {}),
    };
    await this.actionsRepository.insert(record);
    return record;
  }
}
