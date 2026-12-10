import { randomUUID } from 'node:crypto';
import type { Collection } from 'mongodb';

import {
  WATCHDOG_ALERT_STATUS_EMAIL_FAILED,
  WATCHDOG_ALERT_STATUS_EMAILED,
  WATCHDOG_ALERTS_OWN_COLLECTION,
} from '../alerting/constants/alerting.constants';
import { logger } from '../shared/logger';
import { getDatabase } from '../shared/mongo-client';
import type { WatchdogAlertRecordDocument } from '../alerting/types/alerting.types';
import type { OutboxEntry, OutboxMessage, SendOutboxPort } from './notify.types';

const OUTBOX_COLLECTION = 'watchdog_send_outbox';
const MINUTE_MS = 60_000;

/** The wait before each retry. After the last one the message is given up and stays on the dashboard. */
export const RETRY_DELAYS_MS: readonly number[] = [1, 5, 15, 60, 240].map(
  (minutes) => minutes * MINUTE_MS,
);

async function outboxCollection(): Promise<Collection<OutboxEntry>> {
  return (await getDatabase()).collection<OutboxEntry>(OUTBOX_COLLECTION);
}

/** Messages that could not be sent, kept in Mongo so a restart does not lose them. */
export class MongoSendOutbox implements SendOutboxPort {
  async add(entry: OutboxEntry): Promise<void> {
    await (await outboxCollection()).insertOne(entry);
  }

  /** Removed as it is handed out, so a message that was delivered can never be sent again. */
  async takeDue(now: Date): Promise<OutboxEntry | null> {
    return (await outboxCollection()).findOneAndDelete(
      { nextAttemptAt: { $lte: now } },
      { sort: { nextAttemptAt: 1 } },
    );
  }

  async markAlertSent(alertId: string, at: Date): Promise<void> {
    const alerts = (await getDatabase()).collection<WatchdogAlertRecordDocument>(
      WATCHDOG_ALERTS_OWN_COLLECTION,
    );
    await alerts.updateOne(
      { _id: alertId, status: WATCHDOG_ALERT_STATUS_EMAIL_FAILED },
      { $set: { status: WATCHDOG_ALERT_STATUS_EMAILED, emailSentAt: at } },
    );
  }
}

/**
 * Keeps a message that just failed for the `failures`th time. False when it has used up its retries
 * or could not be stored: nothing will send it.
 */
export async function queueRetry(
  outbox: SendOutboxPort,
  message: OutboxMessage,
  failures: number,
  now: Date,
): Promise<boolean> {
  const delay = RETRY_DELAYS_MS.at(failures - 1);
  if (delay === undefined) {
    logger.error({ type: message.type, failures }, 'queueRetry: giving up on this message');
    return false;
  }
  try {
    await outbox.add({
      _id: randomUUID(),
      message,
      failures,
      nextAttemptAt: new Date(now.getTime() + delay),
    });
    return true;
  } catch (error) {
    logger.error(
      { type: message.type, error: (error as Error).message },
      'queueRetry: the message could not be kept for a retry',
    );
    return false;
  }
}
