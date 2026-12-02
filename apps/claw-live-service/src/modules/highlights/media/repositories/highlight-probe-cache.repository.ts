import { type HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable } from '@nestjs/common';
import type { Redis } from 'ioredis';

import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import {
  HIGHLIGHT_PROBE_CACHE_IDENTITY_PATTERN,
  HIGHLIGHT_PROBE_CACHE_KEY_PREFIX,
  HIGHLIGHT_PROBE_CACHE_TIMEOUT_MS,
  HIGHLIGHT_PROBE_FACTS_CACHE_SECONDS,
  HIGHLIGHT_PROBE_FAILURE_CACHE_SECONDS,
} from '../constants/highlight-probe-resilience.constants';
import { highlightProbeCacheEntrySchema } from '../schemas/highlight-probe-cache.schema';
import type {
  HighlightProbeCacheEntry,
  HighlightProbeFacts,
} from '../types/highlight-media-module.types';
import { cleanHighlightTitle } from '../utilities/highlight-probe-parse.utility';

/**
 * A short memory of what the link check just learned about one video, so repeated clicks do not
 * ask the site again. The key is the hashed canonical video id (`sourceIdentity`): no link and no raw
 * id is ever a key or a log word. Facts last 10 minutes, a failure 2 minutes, for every user. The
 * cache only ever says "do not ask now": a miss, a slow Redis, a bad value or an error all mean "ask",
 * and nothing here can fail a probe. It exists in the API role only (the worker has no Redis).
 */
@Injectable()
export class HighlightProbeCacheRepository {
  constructor(@Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis) {}

  /** What is remembered for this video, or null. */
  async read(identity: string): Promise<HighlightProbeCacheEntry | null> {
    const key = this.key(identity);
    if (key === null) return null;
    try {
      const stored = await this.within(this.redis.get(key));
      if (typeof stored !== 'string') return null;
      const parsed = highlightProbeCacheEntrySchema.safeParse(JSON.parse(stored));
      if (!parsed.success) return null;
      return parsed.data.ok
        ? {
            ok: true,
            facts: { ...parsed.data.facts, title: cleanHighlightTitle(parsed.data.facts.title) },
          }
        : parsed.data;
    } catch {
      return null;
    }
  }

  async storeFacts(identity: string, facts: HighlightProbeFacts): Promise<void> {
    await this.write(identity, { ok: true, facts }, HIGHLIGHT_PROBE_FACTS_CACHE_SECONDS);
  }

  async storeFailure(identity: string, code: HighlightErrorCode): Promise<void> {
    await this.write(identity, { ok: false, code }, HIGHLIGHT_PROBE_FAILURE_CACHE_SECONDS);
  }

  private async write(
    identity: string,
    entry: HighlightProbeCacheEntry,
    seconds: number,
  ): Promise<void> {
    const key = this.key(identity);
    if (key === null) return;
    try {
      await this.within(this.redis.set(key, JSON.stringify(entry), 'EX', seconds));
    } catch {
      // A cache that cannot be written only means the next click asks again.
    }
  }

  private key(identity: string): string | null {
    return HIGHLIGHT_PROBE_CACHE_IDENTITY_PATTERN.test(identity)
      ? `${HIGHLIGHT_PROBE_CACHE_KEY_PREFIX}${identity}`
      : null;
  }

  /** A Redis that does not answer in time counts as a miss, so a probe never waits on it. */
  private within<TValue>(work: Promise<TValue>): Promise<TValue> {
    return new Promise<TValue>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('cache timeout')),
        HIGHLIGHT_PROBE_CACHE_TIMEOUT_MS,
      );
      work.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error('cache error'));
        },
      );
    });
  }
}
