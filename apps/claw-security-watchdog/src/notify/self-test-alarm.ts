import { loadSelfTestConfig } from '../self-test/config';
import { queueRetry } from './send-outbox';
import type { WatchdogNotifier } from './notifier';
import type { NotifyReport, NotifyStorePort, SendOutboxPort } from './notify.types';

export const SELF_TEST_FAILURES_BEFORE_ALARM = 3;
/** Wide enough for three runs in a row, too narrow to hold three with a passing run between them. */
const WINDOW_INTERVALS = 2.5;
/** The clock value that means "the last failure streak is over; the next one may send". */
const ARMED = new Date(0);

const ALARM: NotifyReport = {
  subject: `[ClawAI Watchdog] Self-test failed ${SELF_TEST_FAILURES_BEFORE_ALARM} times in a row`,
  lines: [
    `The watchdog's own test request has failed ${SELF_TEST_FAILURES_BEFORE_ALARM} times in a row, so it may be missing real attacks.`,
    'Check that the web server is up and that its access log is still being written and read.',
    'This is sent once; it is sent again only after the test has recovered and then failed again.',
  ],
};

/** Sends one message at once when the self-test keeps failing, instead of waiting for the digest. */
export async function checkSelfTest(
  store: NotifyStorePort,
  sender: Pick<WatchdogNotifier, 'sendReport'>,
  outbox: SendOutboxPort,
  now: Date,
): Promise<boolean> {
  const { edgeUrl, intervalMs } = loadSelfTestConfig();
  if (edgeUrl === null) return false;
  const since = new Date(now.getTime() - WINDOW_INTERVALS * intervalMs);
  const failures = await store.countSelfTestFailures(since);
  const sentAt = await store.getLastSent('self-test-alarm');
  const armed = sentAt === null || sentAt.getTime() === ARMED.getTime();
  if (failures === 0 && !armed) await store.setLastSent('self-test-alarm', ARMED);
  if (failures < SELF_TEST_FAILURES_BEFORE_ALARM || !armed) return false;
  // Recorded first: a failed write must not turn into a message every minute.
  await store.setLastSent('self-test-alarm', now);
  try {
    return await sender.sendReport(ALARM);
  } catch (error) {
    if (!(await queueRetry(outbox, { type: 'report', report: ALARM }, 1, now))) {
      await store.setLastSent('self-test-alarm', ARMED);
    }
    throw error;
  }
}
