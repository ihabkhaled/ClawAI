import { emitWatchdogEvent, onWatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import { loadSelfTestConfig } from './config';
import { runSelfTest } from './run-self-test';

/** The log watcher must be tailing before the first round, or it would miss the line. */
const FIRST_RUN_DELAY_MS = 60_000;
const EVENT_TIMEOUT_MS = 30_000;

/** Starts the scheduled self-test. Off unless `WATCHDOG_SELF_TEST_URL` names the edge. */
export function start(): void {
  const { edgeUrl, intervalMs } = loadSelfTestConfig();
  if (edgeUrl === null) {
    logger.info('self-test disabled: WATCHDOG_SELF_TEST_URL is not set');
    return;
  }
  const run = (): void => {
    runSelfTest({
      edgeUrl,
      eventTimeoutMs: EVENT_TIMEOUT_MS,
      subscribe: onWatchdogEvent,
      emit: emitWatchdogEvent,
    }).catch((error: unknown) => {
      logger.error(
        { error: error instanceof Error ? error.message : String(error) },
        'self-test run crashed',
      );
    });
  };
  // The interval starts with the first run: started together, a 60 s interval would fire twice at once.
  setTimeout(() => {
    run();
    setInterval(run, intervalMs).unref();
  }, FIRST_RUN_DELAY_MS).unref();
}
