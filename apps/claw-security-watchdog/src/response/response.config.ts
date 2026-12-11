import type { LogWatcherConfig } from '../watchers/log/config';
import { BLOCK_OUTBOX_DIR, CRAWLER_RANGE_FILES } from './response.constants';

export interface ResponseConfig {
  accessLogPaths: string[];
  authLogPaths: string[];
  outboxDir: string;
  collectorDir: string;
  crawlerRangeFiles: readonly string[];
  monitoredDomains: string[];
}

/** No new env vars: the logs are the log watcher's own, and the directories are fixed mounts. */
export function loadResponseConfig(
  logs: Pick<LogWatcherConfig, 'nginxAccessLogPaths' | 'osAuthLogPaths'>,
  collectorDir: string,
): ResponseConfig {
  return {
    accessLogPaths: logs.nginxAccessLogPaths,
    authLogPaths: logs.osAuthLogPaths,
    outboxDir: BLOCK_OUTBOX_DIR,
    collectorDir,
    crawlerRangeFiles: CRAWLER_RANGE_FILES,
    monitoredDomains: (process.env['WATCHDOG_MONITORED_DOMAINS'] ?? '')
      .split(',')
      .map((domain) => domain.trim())
      .filter(Boolean),
  };
}
