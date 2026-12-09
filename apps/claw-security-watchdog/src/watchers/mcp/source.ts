import { logger } from '../../shared/logger.js';
import type { McpActivityEvent } from './types.js';

/**
 * The data source this watcher runs against. Kept as a tiny interface so production code can be
 * backed by the plugin-service feed over HTTP, and tests
 * can hand it a fixed array with no network, no RabbitMQ, no database.
 */
export interface McpActivitySource {
  /**
   * Returns every `McpActivityEvent` recorded since the last call. Throws `McpFeedUnreachableError`
   * (and only that) when the feed cannot be read; the watcher then reports `feed-unreachable`.
   */
  pull(): Promise<McpActivityEvent[]>;
}

/** The feed could not be read (down, refused, timed out, too large, not JSON). The message never carries the URL or token. */
export class McpFeedUnreachableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpFeedUnreachableError';
  }
}

/**
 * The source used when `WATCHDOG_MCP_FEED_URL` or `INTER_SERVICE_AUTH_TOKEN` is not set: an empty
 * feed, reported as `feed-not-wired`. The real source is `HttpMcpActivitySource`
 * (`feed/feed-client.ts`), which reads plugin-service's `activity-feed`; see
 * docs/08-runtime-devops/watchdog-mcp-feed.md.
 */
export class NotWiredMcpActivitySource implements McpActivitySource {
  private warned = false;

  async pull(): Promise<McpActivityEvent[]> {
    if (!this.warned) {
      this.warned = true;
      logger.warn(
        { watcher: 'mcp' },
        'WATCHDOG_MCP_FEED_URL or INTER_SERVICE_AUTH_TOKEN is not set; the MCP watcher reads nothing',
      );
    }
    return [];
  }
}
