import { logger } from '../shared/logger';
import { WATCHDOG_MONITORING_GAP_RESOLVE_AFTER_MS } from './constants/alerting.constants';
import { WatchdogAlertMailer } from './mailer/watchdog-alert-mailer';
import { WatchdogAlertStore } from './mongo/watchdog-alert-store';
import {
  toAlertRecordInput,
  toEventAlertInput,
  toAlertSummary,
} from './utilities/alert-record-mapper.utility';
import type {
  WatchdogEvent,
  WatchdogFindingDocument,
  WatchdogAlertRecordDocument,
} from './types/alerting.types';
import type { WatchdogAlertMailerPort, WatchdogAlertStorePort } from './types/ports.types';

/**
 * Reacts to one `watchdog_findings` document: dedupes it, and — for HIGH severity only — sends
 * the immediate admin email. LOW severity alerts are left `pending` for `DigestScheduler` to
 * sweep up later. Never triggers anything for `recommendedAction: 'none'`.
 */
export class AlertDispatcher {
  constructor(
    private readonly store: WatchdogAlertStorePort = new WatchdogAlertStore(),
    private readonly mailer: WatchdogAlertMailerPort = new WatchdogAlertMailer(),
  ) {}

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
   */
  async handleEvent(event: WatchdogEvent): Promise<void> {
    const input = toEventAlertInput(event);
    if (input === null) {
      return;
    }
    const outcome = await this.store.recordEventOccurrence(input);
    if (outcome === null || (!outcome.created && !outcome.reopened)) {
      return;
    }
    const doc = outcome.document;
    const lastSeenMs = doc.lastSeenAt?.getTime() ?? Date.now();
    const quiet =
      doc.category === 'monitoring-gap' ||
      Date.now() - lastSeenMs > WATCHDOG_MONITORING_GAP_RESOLVE_AFTER_MS;
    await this.notify(doc, event.id, quiet);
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

    try {
      const sent = await this.mailer.sendImmediateAlert(toAlertSummary(claimed));
      if (!sent) {
        // Email disabled / not configured: the alert must not claim it was emailed.
        await this.store.markEmailOutcome(claimed._id, 'stored');
      }
    } catch (error) {
      await this.store.markEmailOutcome(claimed._id, 'email-failed').catch(() => {
        // Status correction is best effort; the failure itself is logged below.
      });
      // The alert is already marked EMAILED (claimed before the send attempt) by policy: this
      // module must never send more than one email per unique finding, even when the first
      // attempt fails. The alert is still visible and ack-able on the dashboard either way, and
      // a stuck SMTP outage is something an operator notices from THIS loud log line, not from a
      // silent retry storm against the admin mailbox.
      logger.error(
        { findingId: sourceId, error: (error as Error).message },
        'AlertDispatcher.handleFinding: immediate email send failed',
      );
    }
  }
}
