import { createReloadingFile } from '../ip-intel/reloading-file';
import { createOwnWorkLabeller } from '../own-pass/own-work-labeller';
import { onWatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import { loadHostCollectorDir } from '../watchers/host/config';
import { loadLogWatcherConfig } from '../watchers/log/config';
import { blockAccountsAt, unblockAccountsAt } from './account-block.client';
import { AdminAddressTracker } from './admin-address-tracker';
import { BlockService } from './block-service';
import { readBlockerStatus, writeBlockRequests } from './blocker-files';
import {
  MongoAdminAddressStore,
  MongoBlockStore,
  MongoResponseSettingsStore,
} from './mongo-response-stores';
import {
  createOwnAddressReader,
  parseCrawlerRanges,
  type AddressRange,
} from './protected-addresses';
import { loadResponseConfig, type ResponseConfig } from './response.config';
import { CRAWLER_RANGE_MAX_BYTES, RESPONSE_TICK_MS } from './response.constants';
import type { BlockerStatus, BlockStore, ResponseSettingsStore } from './response.types';

export interface ResponseRuntime {
  service: BlockService;
  store: BlockStore;
  settings: ResponseSettingsStore;
  tracker: AdminAddressTracker;
  blockerStatus: () => Promise<BlockerStatus>;
  adminsKnown: () => boolean;
  ensureIndexes: () => Promise<void>;
}

function createCrawlerRangeReader(files: readonly string[]): () => Promise<AddressRange[] | null> {
  const readers = files.map(() => createReloadingFile(parseCrawlerRanges, CRAWLER_RANGE_MAX_BYTES));
  return async () => {
    // The first file that gives ranges wins: the refreshed copy, then the committed baseline.
    for (const [index, file] of files.entries()) {
      const ranges = (await readers.at(index)?.(file)) ?? null;
      if (ranges !== null) return ranges;
    }
    return null;
  };
}

export function createResponseRuntime(config: ResponseConfig): ResponseRuntime {
  const store = new MongoBlockStore();
  const settings = new MongoResponseSettingsStore();
  const admins = new MongoAdminAddressStore();
  const tracker = new AdminAddressTracker({
    accessLogPaths: config.accessLogPaths,
    authLogPaths: config.authLogPaths,
    store: admins,
  });
  const blockerStatus = (): Promise<BlockerStatus> =>
    readBlockerStatus(config.collectorDir, new Date());
  const ownFromContainer = createOwnAddressReader(config.monitoredDomains);
  const service = new BlockService({
    accessLogPaths: config.accessLogPaths,
    store,
    settings,
    admins,
    adminsKnown: () => tracker.isReady(),
    crawlerRanges: createCrawlerRangeReader(config.crawlerRangeFiles),
    ownAddresses: async () =>
      new Set([...(await ownFromContainer()), ...(await blockerStatus()).ownAddresses]),
    publish: (active, now) => writeBlockRequests(config.outboxDir, active, now),
    blockAccounts: blockAccountsAt,
    unblockAccounts: unblockAccountsAt,
    labelOwnWork: createOwnWorkLabeller(),
  });
  return {
    service,
    store,
    settings,
    tracker,
    blockerStatus,
    adminsKnown: () => tracker.isReady(),
    ensureIndexes: async () => {
      await store.ensureIndexes();
      await admins.ensureIndexes();
    },
  };
}

const shared: { runtime: ResponseRuntime | null } = { runtime: null };

/** The one runtime the event listener and the admin routes share. */
export function getResponseRuntime(): ResponseRuntime {
  shared.runtime ??= createResponseRuntime(
    loadResponseConfig(loadLogWatcherConfig(), loadHostCollectorDir()),
  );
  return shared.runtime;
}

/** Starts auto-response. Never waits for Mongo or for the log backlog. */
export function start(runtime: ResponseRuntime = getResponseRuntime()): () => void {
  const unsubscribe = onWatchdogEvent((event) => runtime.service.observe(event));
  void runtime
    .ensureIndexes()
    .then(() => runtime.tracker.start())
    .catch((error: unknown) => {
      logger.error({ error: String(error) }, 'auto-block: start failed; nothing will be blocked');
    });
  const timer = setInterval(() => {
    void runtime.service.tick().catch((error: unknown) => {
      logger.warn({ error: String(error) }, 'auto-block: tick failed');
    });
  }, RESPONSE_TICK_MS);
  timer.unref();
  return () => {
    clearInterval(timer);
    unsubscribe();
    runtime.tracker.stop();
  };
}
