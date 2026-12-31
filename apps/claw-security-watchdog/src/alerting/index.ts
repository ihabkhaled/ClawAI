import { requestEvidence } from '../evidence';
import { MongoNotifyStore } from '../notify/mongo-notify-store';
import { WatchdogNotifier } from '../notify/notifier';
import { NotifyScheduler } from '../notify/notify-scheduler';
import { logger } from '../shared/logger';
import { AlertDispatcher } from './alert-dispatcher';
import { getAlertBacklogRetentionDays, getAlertingHttpPort } from './config';
import { AlertResolutionSweeper } from './alert-resolution-sweeper';
import { DigestScheduler } from './digest-scheduler';
import { startWatchdogAlertingServer } from './http/server';
import { WatchdogAlertStore } from './mongo/watchdog-alert-store';
import { WatchdogEventsPoller } from './mongo/watchdog-events-poller';
import { WatchdogFindingsWatcher } from './mongo/watchdog-findings-watcher';

export { AlertDispatcher } from './alert-dispatcher';
export { getAlertingHttpPort, getDigestIntervalMs } from './config';
export { DigestScheduler } from './digest-scheduler';
export { handleWatchdogAlertingRequest, startWatchdogAlertingServer } from './http/server';
export { WatchdogAlertMailer } from './mailer/watchdog-alert-mailer';
export { WatchdogAlertStore } from './mongo/watchdog-alert-store';
export { WatchdogEventsPoller } from './mongo/watchdog-events-poller';
export { WatchdogFindingsWatcher } from './mongo/watchdog-findings-watcher';
export type {
  AlertSeverity,
  AuthenticatedAdmin,
  QualifyingRecommendedAction,
  RecommendedAction,
  WatchdogAlertRecordDocument,
  WatchdogAlertSummary,
} from './types/alerting.types';

export interface AlertingStartOptions {
  /**
   * Whether this call should also bind this module's own standalone HTTP server on
   * `getAlertingHttpPort()`. Default `true`, for a caller that runs alerting on its own (tests,
   * a standalone deployment). The service's single combined HTTP entrypoint
   * (`src/http/server.ts`) passes `false` and mounts `handleWatchdogAlertingRequest` into its own
   * server instead, so the port is bound exactly once, never twice.
   */
  startHttpServer?: boolean;
}

/**
 * Entry point for the alerting module. Like `src/retention/index.ts`, this is NOT a
 * `src/watchers/<domain>` directory — it reacts to `watchdog_findings` across every domain and
 * serves the admin dashboard's HTTP surface, it is not a per-event watcher — so `main.ts`'s
 * `readdir`-over-`watchers/` loader does not pick this up automatically. `src/main.ts` calls this
 * the same way a watcher's `start()` is called, with `{ startHttpServer: false }` since it mounts
 * the alerting HTTP routes into the service's one combined HTTP server itself.
 */
export async function start(options: AlertingStartOptions = {}): Promise<void> {
  const { startHttpServer = true } = options;
  const store = new WatchdogAlertStore();
  await store.ensureIndexes();

  const notifier = new WatchdogNotifier();
  const dispatcher = new AlertDispatcher(
    store,
    notifier,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    requestEvidence,
  );
  const findingsWatcher = new WatchdogFindingsWatcher((finding) =>
    dispatcher.handleFinding(finding),
  );
  await findingsWatcher.start();

  // Events are the source of truth: alert from them directly (backlog first, then poll) so the
  // dashboard works with no AI model configured and no change-stream support.
  const eventsPoller = new WatchdogEventsPoller(
    (event) => dispatcher.handleEvent(event),
    getAlertBacklogRetentionDays(),
  );
  await eventsPoller.start();
  dispatcher.startPendingSweep();
  // After the backlog pass, so stale historic gap alerts it just created close right away.
  const resolutionSweeper = new AlertResolutionSweeper(store);
  await resolutionSweeper.start();

  const notifyStore = new MongoNotifyStore();
  new DigestScheduler(store, notifier, notifyStore).start();
  new NotifyScheduler(notifyStore, notifier).start();

  if (startHttpServer) {
    await startWatchdogAlertingServer(getAlertingHttpPort());
  }

  logger.info(
    { startHttpServer },
    'alerting module started: findings watcher and digest scheduler are live',
  );
}
