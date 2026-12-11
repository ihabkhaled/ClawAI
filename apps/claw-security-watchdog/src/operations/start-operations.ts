/** Schedules the operations jobs of ADR-284. Each one is guarded: a failed pass is logged and retried. */
import { emitWatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import { mongoExploitWatchStore, runExploitWatch } from './cve-watch/exploit-watch-job';
import { loadInventory } from './cve-watch/inventory';
import {
  DEPLOY_HISTORY_PATH,
  mongoDeploymentStore,
  readDeployHistoryTail,
  runDeploymentJob,
} from './deployments/deployment-job';
import {
  EXPOSURE_CHECK_INTERVAL_MS,
  EXPOSURE_FIRST_CHECK_DELAY_MS,
} from './exposure/exposure.constants';
import { mongoExposureStore, runExposureJob } from './exposure/exposure-job';
import { loadExposureTarget } from './exposure/exposure-target';
import { networkProbes } from './exposure/network-probes';
import { OPERATION_JOB_INTERVAL_MS, reportJobActive, reportJobIdle } from './job-status';
import { defaultOperationsDeps, postureDeps } from './operations-deps';
import { recordCurrentMonth } from './posture/posture-month';

const FIRST_PASS_DELAY_MS = 30_000;
const POSTURE_INTERVAL_MS = 6 * 3_600_000;

function schedule(
  label: string,
  firstDelayMs: number,
  intervalMs: number,
  pass: () => Promise<unknown>,
): () => void {
  const run = (): void => {
    void pass().catch((error: unknown) => {
      logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        `${label} failed`,
      );
    });
  };
  const first = setTimeout(run, firstDelayMs);
  const timer = setInterval(run, intervalMs);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

async function exposurePass(): Promise<void> {
  const hostname = loadExposureTarget();
  if (hostname === null) {
    reportJobIdle(
      'exposure-check',
      'source-not-configured',
      'No public host name is configured, so there is nothing to check from outside.',
    );
    return;
  }
  await runExposureJob({
    hostname,
    probes: networkProbes,
    store: mongoExposureStore,
    emit: emitWatchdogEvent,
    now: () => new Date(),
  });
  reportJobActive('exposure-check', `Checking ${hostname} from outside every 6 hours.`);
}

/** Starts every job; returns the function that stops them all. */
export function startOperations(): () => void {
  const deps = postureDeps(defaultOperationsDeps());
  const stops = [
    schedule(
      'exposure check',
      EXPOSURE_FIRST_CHECK_DELAY_MS,
      EXPOSURE_CHECK_INTERVAL_MS,
      exposurePass,
    ),
    schedule(
      'deployment markers',
      FIRST_PASS_DELAY_MS,
      OPERATION_JOB_INTERVAL_MS['deployment-markers'],
      () =>
        runDeploymentJob({
          read: () => readDeployHistoryTail(DEPLOY_HISTORY_PATH),
          store: mongoDeploymentStore,
          emit: emitWatchdogEvent,
          now: () => new Date(),
        }),
    ),
    schedule('exploit watch', FIRST_PASS_DELAY_MS, OPERATION_JOB_INTERVAL_MS['exploit-watch'], () =>
      runExploitWatch({
        store: mongoExploitWatchStore,
        inventory: loadInventory,
        emit: emitWatchdogEvent,
        now: () => new Date(),
      }),
    ),
    // After the first exposure check, so the month is not first recorded as "never checked".
    schedule('posture record', EXPOSURE_FIRST_CHECK_DELAY_MS * 3, POSTURE_INTERVAL_MS, () =>
      recordCurrentMonth(deps, new Date()),
    ),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
