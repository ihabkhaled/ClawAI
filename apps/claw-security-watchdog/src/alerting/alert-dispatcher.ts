import { logger } from '../shared/logger';
import { WatchdogAlertMailer } from './mailer/watchdog-alert-mailer';
import { WatchdogAlertStore } from './mongo/watchdog-alert-store';
import { toAlertRecordInput, toAlertSummary } from './utilities/alert-record-mapper.utility';
import type { WatchdogFindingDocument } from './types/alerting.types';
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

    if (created.severity === 'low') {
      logger.info({ findingId: finding.id }, 'AlertDispatcher.handleFinding: queued for digest');
      return;
    }

    const claimed = await this.store.claimForImmediateEmail(created._id);
    if (claimed === null) {
      // Already claimed by a concurrent pass — never send a second email for the same alert.
      logger.warn(
        { findingId: finding.id },
        'AlertDispatcher.handleFinding: already claimed, skipping send',
      );
      return;
    }

    try {
      await this.mailer.sendImmediateAlert(toAlertSummary(claimed));
    } catch (error) {
      // The alert is already marked EMAILED (claimed before the send attempt) by policy: this
      // module must never send more than one email per unique finding, even when the first
      // attempt fails. The alert is still visible and ack-able on the dashboard either way, and
      // a stuck SMTP outage is something an operator notices from THIS loud log line, not from a
      // silent retry storm against the admin mailbox.
      logger.error(
        { findingId: finding.id, error: (error as Error).message },
        'AlertDispatcher.handleFinding: immediate email send failed',
      );
    }
  }
}
