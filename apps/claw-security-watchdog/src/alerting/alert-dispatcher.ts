import { randomUUID } from 'node:crypto';
import { emailAdvice, type EmailAdvice } from '../ai-alerts/email-advice';
import type { EvidenceRequester } from '../evidence/evidence-request';
import { MongoSendOutbox, queueRetry } from '../notify/send-outbox';
import { createOwnWorkLabeller, type OwnWorkLabeller } from '../own-pass/own-work-labeller';
import { getWatchdogEventsCollection } from '../shared/mongo-client';
import { logger } from '../shared/logger';
import { suppressesEvent } from '../triage/suppression';
import {
  WATCHDOG_HOUR_MS,
  WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR,
  WATCHDOG_MONITORING_GAP_RESOLVE_AFTER_MS,
  WATCHDOG_PENDING_SWEEP_BATCH_SIZE,
  WATCHDOG_PENDING_SWEEP_INTERVAL_MS,
} from './constants/alerting.constants';
import { WatchdogAlertMailer } from './mailer/watchdog-alert-mailer';
import { WatchdogAlertStore } from './mongo/watchdog-alert-store';
import {
  toAlertRecordInput,
  toEventAlertInput,
  toAlertSummary,
} from './utilities/alert-record-mapper.utility';
import { overflowReport } from './utilities/overflow-report.utility';
import type {
  WatchdogEvent,
  WatchdogFindingDocument,
  WatchdogAlertRecordDocument,
} from './types/alerting.types';
import type { WatchdogAlertMailerPort, WatchdogAlertStorePort } from './types/ports.types';
import type { SendOutboxPort } from '../notify/notify.types';

async function findStoredEvent(id: string): Promise<WatchdogEvent | null> {
  const events = await getWatchdogEventsCollection<WatchdogEvent>();
  return events.findOne({ id });
}

/** A monitoring gap, or something last seen hours ago: kept on the dashboard, never pages. */
function isQuietAlert(alert: WatchdogAlertRecordDocument): boolean {
  const seenMs = (alert.lastSeenAt ?? alert.createdAt).getTime();
  return (
    alert.category === 'monitoring-gap' ||
    Date.now() - seenMs > WATCHDOG_MONITORING_GAP_RESOLVE_AFTER_MS
  );
}

/**
 * Reacts to one `watchdog_findings` document: dedupes it, and — for HIGH severity only — sends
 * the immediate admin email. LOW severity alerts are left `pending` for `DigestScheduler` to
 * sweep up later. Never triggers anything for `recommendedAction: 'none'`.
 */
export class AlertDispatcher {
  /** When each immediate message of the last hour went out. In memory: a restart starts afresh. */
  private sentAt: number[] = [];
  private lastSummaryAt = Number.NEGATIVE_INFINITY;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private sweeping = false;

  constructor(
    private readonly store: WatchdogAlertStorePort = new WatchdogAlertStore(),
    private readonly mailer: WatchdogAlertMailerPort = new WatchdogAlertMailer(),
    private readonly isSuppressed: (event: WatchdogEvent) => Promise<boolean> = suppressesEvent,
    private readonly findEvent: (id: string) => Promise<WatchdogEvent | null> = findStoredEvent,
    private readonly outbox: SendOutboxPort = new MongoSendOutbox(),
    private readonly advice: Pick<EmailAdvice, 'prepare'> = emailAdvice,
    private readonly labelOwnWork: OwnWorkLabeller = createOwnWorkLabeller(),
    private readonly requestEvidence: EvidenceRequester = async () => undefined,
  ) {}

  startPendingSweep(): void {
    this.sweepTimer = setInterval(() => {
      void this.sweepPending().catch((error: unknown) => {
        logger.error({ error: (error as Error).message }, 'AlertDispatcher.sweepPending: failed');
      });
    }, WATCHDOG_PENDING_SWEEP_INTERVAL_MS);
  }

  stopPendingSweep(): void {
    if (this.sweepTimer !== null) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  /**
   * Sends the high alerts still `pending` (the claim failed, or the process stopped before it), then
   * the summary of those held back by the hourly budget. The atomic claim stops a second send.
   */
  async sweepPending(now: Date = new Date()): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      for (const alert of await this.store.listPendingHigh(WATCHDOG_PENDING_SWEEP_BATCH_SIZE)) {
        // An unreadable event suppresses nothing: sending is the safe side.
        const event =
          alert.lastEventId === undefined
            ? null
            : await this.findEvent(alert.lastEventId).catch(() => null);
        if (event !== null && (await this.isSuppressed(event))) {
          await this.store.markSuppressed(alert._id);
          continue;
        }
        await this.notify(alert, alert.findingId, isQuietAlert(alert));
      }
      await this.sendHeldSummary(now);
    } finally {
      this.sweeping = false;
    }
  }

  async handleFinding(finding: WatchdogFindingDocument): Promise<void> {
    logger.debug(
      { findingId: finding.id, recommendedAction: finding.recommendedAction },
      'AlertDispatcher.handleFinding: received',
    );
    const input = toAlertRecordInput(finding);
    if (input === null) {
      // recommendedAction === 'none' — alerting never reacts to it.
      return;
    }

    const created = await this.store.createIfNew(input);
    if (created === null) {
      logger.debug(
        { findingId: finding.id },
        'AlertDispatcher.handleFinding: already recorded, skipping',
      );
      return;
    }

    await this.notify(created, finding.id);
  }

  /**
   * Reacts to one `watchdog_events` document ('suspicious' / 'confirmed-threat'): folds it into
   * the one alert for its (domain, source, summary). The FIRST occurrence can email, and so can a
   * recurrence that reopens an acknowledged alert; every other repeat only bumps the counter.
   * An event a signed own-work pass covers is stored with the actor's name and never sent.
   */
  async handleEvent(event: WatchdogEvent): Promise<void> {
    const actor = event.severity === 'info' ? null : await this.labelOwnWork(event);
    const input = toEventAlertInput(event, actor);
    if (input === null) {
      return;
    }
    const outcome = await this.store.recordEventOccurrence(input);
    if (outcome === null) {
      return;
    }
    const doc = outcome.document;
    if (input.ownWorkActor !== undefined) {
      logger.info(
        { findingId: event.id, actor: input.ownWorkActor },
        'AlertDispatcher.handleEvent: our own work, stored without a message',
      );
      return;
    }
    if (!outcome.created && !outcome.reopened) {
      // A new address in a running campaign sends nothing, but a rule that covers it still counts it.
      // An event no rule covers takes a suppressed campaign out of hiding.
      const hidden = doc.suppressed === true && doc.status === 'stored';
      if (hidden || outcome.joinedSource === true) {
        const covered = await this.isSuppressed(event);
        if (hidden && !covered) {
          await this.store.releaseSuppressed(doc._id);
        }
      }
      return;
    }
    if (await this.isSuppressed(event)) {
      // A triage suppression rule: kept on the dashboard, sent neither now nor in a digest.
      await this.store.markSuppressed(doc._id);
      return;
    }
    // Never awaited: saving log lines must not delay or stop the message.
    void this.requestEvidence(doc, event, outcome).catch((error: unknown) => {
      logger.warn({ error: (error as Error).message }, 'evidence request failed');
    });
    await this.notify(doc, event.id, isQuietAlert(doc));
  }

  private async notify(
    created: WatchdogAlertRecordDocument,
    sourceId: string,
    suppressEmail = false,
  ): Promise<void> {
    if (created.severity === 'low') {
      logger.info({ findingId: sourceId }, 'AlertDispatcher.handleFinding: queued for digest');
      return;
    }

    // A short, bounded wait for the AI explanation (nothing while AI is off). The alert is still
    // `pending` here, so a restart during the wait leaves it to the sweep.
    if (!suppressEmail && this.hasBudget()) {
      await this.advice.prepare(created);
    }

    if (!suppressEmail && !this.hasBudget()) {
      await this.store.holdForSummary(created._id);
      logger.warn({ findingId: sourceId }, 'AlertDispatcher: hourly budget used, held for summary');
      return;
    }

    const claimed = await this.store.claimForImmediateEmail(created._id);
    if (claimed === null) {
      // Already claimed by a concurrent pass — never send a second email for the same alert.
      logger.warn(
        { findingId: sourceId },
        'AlertDispatcher.handleFinding: already claimed, skipping send',
      );
      return;
    }

    if (suppressEmail) {
      // Monitoring gaps and stale backlog stay on the dashboard; they never page the admin.
      await this.store.markEmailOutcome(claimed._id, 'stored');
      return;
    }

    const attemptedAt = Date.now();
    this.sentAt.push(attemptedAt);
    try {
      const sent = await this.mailer.sendImmediateAlert(toAlertSummary(claimed));
      if (!sent) {
        // Nothing left the service, so it does not count against the budget.
        this.sentAt.splice(this.sentAt.lastIndexOf(attemptedAt), 1);
        // Email disabled / not configured: the alert must not claim it was emailed.
        await this.store.markEmailOutcome(claimed._id, 'stored');
      }
    } catch (error) {
      await this.store.markEmailOutcome(claimed._id, 'email-failed').catch(() => {
        // Status correction is best effort; the failure itself is logged below.
      });
      logger.error(
        { findingId: sourceId, error: (error as Error).message },
        'AlertDispatcher.handleFinding: immediate email send failed',
      );
      // Retried from the outbox, a few times with growing gaps.
      await queueRetry(
        this.outbox,
        { type: 'alert', alert: toAlertSummary(claimed) },
        1,
        new Date(),
      );
    }
  }

  private hasBudget(): boolean {
    const hourAgo = Date.now() - WATCHDOG_HOUR_MS;
    this.sentAt = this.sentAt.filter((at) => at > hourAgo);
    return this.sentAt.length < WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR;
  }

  /** At most one summary an hour of everything the budget held back. */
  private async sendHeldSummary(now: Date): Promise<void> {
    if (now.getTime() - this.lastSummaryAt < WATCHDOG_HOUR_MS) return;
    const batchId = randomUUID();
    const held = await this.store.claimHeldBatch(batchId);
    if (held.length === 0) return;
    this.lastSummaryAt = now.getTime();
    const report = overflowReport(held.map(toAlertSummary));
    let sent = false;
    try {
      sent = await this.mailer.sendReport(report);
    } catch (error) {
      logger.error(
        { batchId, count: held.length, error: (error as Error).message },
        'AlertDispatcher: over-budget summary failed',
      );
      // The batch stays `digesting` until the retry succeeds or is given up.
      if (await queueRetry(this.outbox, { type: 'report', report, batchId }, 1, now)) return;
    }
    await this.store.markDigestSent(batchId, sent);
  }
}
