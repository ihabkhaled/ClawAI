import { logger } from '../shared/logger';
import { queueRetry } from './send-outbox';
import type { WatchdogAlertStorePort } from '../alerting/types/ports.types';
import type { WatchdogNotifier } from './notifier';
import type { OutboxEntry, OutboxMessage, SendOutboxPort } from './notify.types';

/** A long outage leaves a queue; it drains this many messages a run, not all at once. */
export const RETRIES_PER_RUN = 5;

type RetrySender = Pick<
  WatchdogNotifier,
  'sendImmediateAlert' | 'sendReminder' | 'sendDigest' | 'sendReport'
>;

type BatchStore = Pick<WatchdogAlertStorePort, 'markDigestSent'>;

/** Sends the messages in the outbox that are due, and records what became of their alerts. */
export class SendRetrier {
  constructor(
    private readonly outbox: SendOutboxPort,
    private readonly sender: RetrySender,
    private readonly batches: BatchStore,
  ) {}

  async run(now: Date): Promise<void> {
    for (let taken = 0; taken < RETRIES_PER_RUN; taken += 1) {
      const entry = await this.outbox.takeDue(now);
      if (entry === null) return;
      await this.retry(entry, now);
    }
  }

  private async retry({ message, failures }: OutboxEntry, now: Date): Promise<void> {
    let sent: boolean;
    try {
      sent = await this.send(message);
    } catch (error) {
      logger.warn(
        { type: message.type, failures: failures + 1, error: (error as Error).message },
        'SendRetrier: retry failed',
      );
      if (!(await queueRetry(this.outbox, message, failures + 1, now))) {
        await this.closeBatch(message, false);
      }
      return;
    }
    if (message.type === 'alert' && sent) {
      await this.outbox.markAlertSent(message.alert.id, now);
    }
    await this.closeBatch(message, sent);
  }

  private send(message: OutboxMessage): Promise<boolean> {
    switch (message.type) {
      case 'alert':
        return this.sender.sendImmediateAlert(message.alert);
      case 'reminder':
        return this.sender.sendReminder(message.alert);
      case 'digest':
        return this.sender.sendDigest(message.alerts, message.lead);
      case 'report':
        return this.sender.sendReport(message.report);
    }
  }

  /** A digest or summary batch leaves `digesting` here: sent, or kept on the dashboard only. */
  private async closeBatch(message: OutboxMessage, sent: boolean): Promise<void> {
    if ('batchId' in message && message.batchId !== undefined) {
      await this.batches.markDigestSent(message.batchId, sent);
    }
  }
}
