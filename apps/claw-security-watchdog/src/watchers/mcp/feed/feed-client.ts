import { logger } from '../../../shared/logger.js';
import type { McpFeedConfig } from '../config.js';
import { McpFeedUnreachableError, type McpActivitySource } from '../source.js';
import type { McpActivityEvent } from '../types.js';
import type { McpCursorStore, McpFeedCursors } from './cursor-store.js';
import { mapFeedPage, parseFeedPage, type McpFeedPage } from './feed-mapper.js';

const EMPTY_CURSORS: McpFeedCursors = { invocations: null, servers: null };

export interface HttpMcpActivitySourceOptions {
  feed: McpFeedConfig & { url: string; token: string };
  cursorStore: McpCursorStore;
  /** Test hook. */
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/** Reads the body in chunks and stops at the cap, so a huge answer is never held in memory. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new McpFeedUnreachableError('feed answer too large');
  }
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let body = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw new McpFeedUnreachableError('feed answer too large');
    }
    body += decoder.decode(value, { stream: true });
  }
  return body + decoder.decode();
}

/**
 * The live source: polls plugin-service's service-token activity feed with a persisted cursor.
 * `pull()` throws `McpFeedUnreachableError` when the feed cannot be read, so the watcher reports
 * itself idle with `feed-unreachable` instead of a quiet "all fine".
 */
export class HttpMcpActivitySource implements McpActivitySource {
  private cursors: McpFeedCursors | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly options: HttpMcpActivitySourceOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  async pull(): Promise<McpActivityEvent[]> {
    const cursors = await this.loadCursors();
    const events: McpActivityEvent[] = [];
    let current = cursors;
    for (let page = 0; page < this.options.feed.maxPagesPerPoll; page += 1) {
      const answer = await this.fetchPage(current);
      const mapped = mapFeedPage(answer);
      if (mapped.dropped > 0) {
        logger.warn({ watcher: 'mcp', dropped: mapped.dropped }, 'mcp feed rows failed validation');
      }
      events.push(...mapped.events);
      current = {
        invocations: answer.invocationsCursor ?? current.invocations,
        servers: answer.serversCursor ?? current.servers,
      };
      await this.persist(current);
      const full =
        answer.invocations.length >= this.options.feed.pageSize ||
        answer.servers.length >= this.options.feed.pageSize;
      if (!full) break;
    }
    return events;
  }

  private async loadCursors(): Promise<McpFeedCursors> {
    if (this.cursors !== null) return this.cursors;
    try {
      this.cursors = (await this.options.cursorStore.load()) ?? EMPTY_CURSORS;
    } catch (error) {
      logger.warn({ watcher: 'mcp', error: String(error) }, 'mcp feed cursor not loaded');
      this.cursors = EMPTY_CURSORS;
    }
    return this.cursors;
  }

  private async persist(cursors: McpFeedCursors): Promise<void> {
    this.cursors = cursors;
    try {
      await this.options.cursorStore.save(cursors);
    } catch (error) {
      logger.warn({ watcher: 'mcp', error: String(error) }, 'mcp feed cursor not saved');
    }
  }

  private buildUrl(cursors: McpFeedCursors): string {
    const url = new URL(this.options.feed.url);
    url.searchParams.set('limit', String(this.options.feed.pageSize));
    if (cursors.invocations !== null) url.searchParams.set('invocationsAfter', cursors.invocations);
    if (cursors.servers !== null) url.searchParams.set('serversAfter', cursors.servers);
    if (cursors.invocations === null && cursors.servers === null) {
      const since = new Date(this.now() - this.options.feed.initialLookbackMs);
      url.searchParams.set('since', since.toISOString());
    }
    return url.toString();
  }

  private async fetchPage(cursors: McpFeedCursors): Promise<McpFeedPage> {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, this.options.feed.timeoutMs);
    try {
      const response = await this.fetchImpl(this.buildUrl(cursors), {
        method: 'GET',
        headers: {
          Authorization: `Service ${this.options.feed.token}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
        redirect: 'error',
      });
      if (!response.ok) throw new McpFeedUnreachableError(`feed answered ${response.status}`);
      const raw = await readCapped(response, this.options.feed.maxBytes);
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new McpFeedUnreachableError('feed answer is not JSON');
      }
      const page = parseFeedPage(parsed);
      if (page === null) throw new McpFeedUnreachableError('feed answer has the wrong shape');
      return page;
    } catch (error) {
      if (error instanceof McpFeedUnreachableError) throw error;
      throw new McpFeedUnreachableError(
        controller.signal.aborted ? 'feed timed out' : 'feed request failed',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
