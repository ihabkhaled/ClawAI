/**
 * The timed jobs of the security signals (`src/signals`, ADR-283): write the traffic counts out,
 * read the sign-in feed, and scan our public pages for key shapes. Started by `main.ts` like any
 * watcher. It reports no heartbeat of its own: a feed that stops answering is a monitoring-gap event.
 */
import { randomUUID } from 'node:crypto';
import { loadSelfTestConfig } from '../../self-test/config';
import { emitWatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { AuthActivityPoller } from '../../signals/accounts/auth-activity.poller';
import { scanPublicResponses } from '../../signals/secrets/response-scan';
import { SecretLeakDetector } from '../../signals/secrets/secret-leak.detector';
import { RESPONSE_SCAN_STATE_ID, SIGNAL_STATE_COLLECTION } from '../../signals/signals.constants';
import { getSignalsCollection } from '../../signals/signals-collections';
import { sharedTrafficRollup } from '../../signals/traffic/traffic-rollup';

const FLUSH_MS = 30_000;
const FEED_MS = 30_000;
const SCAN_MS = 6 * 60 * 60_000;
/** The edge and the frontend need a moment after a deploy. */
const FIRST_SCAN_MS = 2 * 60_000;

const timers: ReturnType<typeof setInterval>[] = [];

function safely(name: string, job: () => Promise<void>): () => void {
  return () => {
    job().catch((error: unknown) => {
      logger.warn(
        { job: name, error: error instanceof Error ? error.message : String(error) },
        'security signals job failed',
      );
    });
  };
}

function every(intervalMs: number, job: () => void): void {
  const timer = setInterval(job, intervalMs);
  timer.unref();
  timers.push(timer);
}

async function runResponseScan(edgeUrl: string, detector: SecretLeakDetector): Promise<void> {
  const nowMs = Date.now();
  const { checked, findings } = await scanPublicResponses(edgeUrl, detector, nowMs);
  for (const finding of findings) {
    emitWatchdogEvent({
      id: randomUUID(),
      domain: 'log',
      severity: finding.severity,
      source: finding.source,
      detectedAt: new Date(nowMs).toISOString(),
      summary: finding.summary,
      rawEvidence: { kind: finding.kind, evidence: finding.evidence },
    });
  }
  const states = await getSignalsCollection<{ _id: string; lastRunAt?: Date; checked?: number }>(
    SIGNAL_STATE_COLLECTION,
  );
  await states.updateOne(
    { _id: RESPONSE_SCAN_STATE_ID },
    { $set: { lastRunAt: new Date(nowMs), checked } },
    { upsert: true },
  );
}

export function start(): void {
  stop();
  every(
    FLUSH_MS,
    safely('traffic-counts', () => sharedTrafficRollup.flush()),
  );

  const poller = new AuthActivityPoller({ emit: emitWatchdogEvent });
  every(
    FEED_MS,
    safely('sign-in-feed', () => poller.tick()),
  );

  const { edgeUrl } = loadSelfTestConfig();
  if (edgeUrl === null) {
    logger.info('response scan disabled: WATCHDOG_SELF_TEST_URL is not set');
    return;
  }
  const detector = new SecretLeakDetector();
  const scan = safely('response-scan', () => runResponseScan(edgeUrl, detector));
  setTimeout(() => {
    scan();
    every(SCAN_MS, scan);
  }, FIRST_SCAN_MS).unref();
}

export function stop(): void {
  for (const timer of timers.splice(0)) clearInterval(timer);
}
