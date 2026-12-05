import type { ChangeStream, ChangeStreamInsertDocument } from 'mongodb';
import { getWatchdogFindingsCollection } from '../../shared/mongo-client';
import { logger } from '../../shared/logger';
import {
  WATCHDOG_ALERT_QUALIFYING_ACTIONS,
  WATCHDOG_FINDINGS_POLL_BATCH_SIZE,
  WATCHDOG_FINDINGS_POLL_INTERVAL_MS,
} from '../constants/alerting.constants';
import type { WatchdogFindingDocument } from '../types/alerting.types';

export type WatchdogFindingHandler = (finding: WatchdogFindingDocument) => Promise<void>;

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Subscribes to new `watchdog_findings` documents whose `recommendedAction` is 'alert' or
 * 'auto-act'. Prefers a Mongo change stream (event-driven, no polling delay); falls back to a
 * short-interval poll when the deployment cannot run one (e.g. a standalone Mongo instance with
 * no replica set — change streams require one). 'none' findings are filtered at the source on
 * both paths, so `handler` never sees them.
 */
export class WatchdogFindingsWatcher {
  private changeStream: ChangeStream<WatchdogFindingDocument> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private pollCursor: Date = new Date(0);
  private stopped = false;

  constructor(private readonly handler: WatchdogFindingHandler) {}

  async start(): Promise<void> {
    logger.debug('WatchdogFindingsWatcher.start: starting');
    try {
      await this.startChangeStream();
    } catch (error) {
      logger.warn(
        { error: describeError(error) },
        'WatchdogFindingsWatcher.start: change stream unavailable, falling back to polling',
      );
      this.startPolling();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.changeStream !== null) {
      await this.changeStream.close().catch((error: unknown) => {
        logger.warn({ error: describeError(error) }, 'WatchdogFindingsWatcher.stop: close failed');
      });
      this.changeStream = null;
    }
  }

  private async startChangeStream(): Promise<void> {
    const collection = await getWatchdogFindingsCollection<WatchdogFindingDocument>();
    const stream = collection.watch(
      [
        {
          $match: {
            operationType: 'insert',
            'fullDocument.recommendedAction': { $in: WATCHDOG_ALERT_QUALIFYING_ACTIONS },
          },
        },
      ],
      { fullDocument: 'updateLookup' },
    );
    this.changeStream = stream;
    stream.on('change', (change) => {
      void this.onChange(change as ChangeStreamInsertDocument<WatchdogFindingDocument>);
    });
    stream.on('error', (error: unknown) => {
      logger.warn(
        { error: describeError(error) },
        'WatchdogFindingsWatcher: change stream error, falling back to polling',
      );
      void this.fallbackToPolling();
    });
    logger.info('WatchdogFindingsWatcher.start: watching via change stream');
  }

  private async onChange(
    change: ChangeStreamInsertDocument<WatchdogFindingDocument>,
  ): Promise<void> {
    const document = change.fullDocument;
    if (document === undefined) {
      return;
    }
    await this.dispatch(document);
  }

  private async fallbackToPolling(): Promise<void> {
    if (this.pollTimer !== null || this.stopped) {
      return;
    }
    if (this.changeStream !== null) {
      await this.changeStream.close().catch(() => {
        // Already falling back to polling; a close failure here is not actionable.
      });
      this.changeStream = null;
    }
    this.startPolling();
  }

  private startPolling(): void {
    logger.info(
      { intervalMs: WATCHDOG_FINDINGS_POLL_INTERVAL_MS },
      'WatchdogFindingsWatcher.start: watching via short-interval poll',
    );
    this.pollTimer = setInterval(() => {
      void this.pollOnce();
    }, WATCHDOG_FINDINGS_POLL_INTERVAL_MS);
  }

  private async pollOnce(): Promise<void> {
    const since = this.pollCursor;
    const collection = await getWatchdogFindingsCollection<WatchdogFindingDocument>();
    const documents = await collection
      .find({
        recommendedAction: { $in: WATCHDOG_ALERT_QUALIFYING_ACTIONS },
        detectedAt: { $gt: since },
      })
      .sort({ detectedAt: 1 })
      .limit(WATCHDOG_FINDINGS_POLL_BATCH_SIZE)
      .toArray();
    for (const document of documents) {
      this.pollCursor =
        document.detectedAt > this.pollCursor ? document.detectedAt : this.pollCursor;
      await this.dispatch(document);
    }
  }

  private async dispatch(document: WatchdogFindingDocument): Promise<void> {
    try {
      await this.handler(document);
    } catch (error) {
      logger.error(
        { findingId: document.id, error: describeError(error) },
        'WatchdogFindingsWatcher: handler failed for finding',
      );
    }
  }
}
