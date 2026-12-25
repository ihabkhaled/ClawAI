import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  ZERO_RETENTION_DUE_SCRIPT,
  ZERO_RETENTION_IS_ACTIVE_SCRIPT,
  ZERO_RETENTION_JOURNAL_KEEP_MS,
  ZERO_RETENTION_OPEN_RUNS_KEY,
  ZERO_RETENTION_PREVIEW_KEY_PREFIX,
  ZERO_RETENTION_PREVIEW_LEASE_SECONDS,
  ZERO_RETENTION_RECHECK_MS,
  ZERO_RETENTION_SHORTEN_SCRIPT,
  ZERO_RETENTION_SWEEP_BATCH,
  ZERO_RETENTION_TRACK_SCRIPT,
  ZERO_RETENTION_UNTRACK_SCRIPT,
} from '../constants/zero-retention.constants';
import type {
  ZeroRetentionOpenRun,
  ZeroRetentionRunRedisPort,
} from '../types/zero-retention.types';
import { runtimeV2KeyFamily } from '../utilities/runtime-v2-key.utility';

const dueSchema = z.array(z.string());
const memberSchema = z.tuple([z.string(), z.string()]);

function memberOf(run: ZeroRetentionOpenRun): string {
  return JSON.stringify([run.runId, run.threadId]);
}

/**
 * What Redis still holds about private agent runs, and which runs must be looked at again. A run that ends in
 * silence (its server died) has no terminal event, so the list, not the event, is what guarantees its purge.
 */
@Injectable()
export class ZeroRetentionRunStore {
  constructor(@Inject(RedisService) private readonly redis: ZeroRetentionRunRedisPort) {}

  /** Puts the run on the list, due one recheck from now. */
  async track(run: ZeroRetentionOpenRun): Promise<void> {
    await this.redis.evalFailFast(
      ZERO_RETENTION_TRACK_SCRIPT,
      [ZERO_RETENTION_OPEN_RUNS_KEY],
      [String(Date.now() + ZERO_RETENTION_RECHECK_MS), memberOf(run)],
    );
  }

  async untrack(run: ZeroRetentionOpenRun): Promise<void> {
    await this.redis.evalFailFast(
      ZERO_RETENTION_UNTRACK_SCRIPT,
      [ZERO_RETENTION_OPEN_RUNS_KEY],
      [memberOf(run)],
    );
  }

  async due(): Promise<ZeroRetentionOpenRun[]> {
    const members = await this.redis.evalFailFast(
      ZERO_RETENTION_DUE_SCRIPT,
      [ZERO_RETENTION_OPEN_RUNS_KEY],
      [String(Date.now()), String(ZERO_RETENTION_SWEEP_BATCH)],
    );
    return dueSchema.parse(members).map((member) => {
      const [runId, threadId] = memberSchema.parse(JSON.parse(member));
      return { runId, threadId };
    });
  }

  async isActive(runId: string): Promise<boolean> {
    const active = await this.redis.evalFailFast(
      ZERO_RETENTION_IS_ACTIVE_SCRIPT,
      [runtimeV2KeyFamily(runId).state],
      [],
    );
    return active === 1;
  }

  /** The journal is the one key of a run with content in it; the others keep a retry from running twice. */
  async shortenJournal(runId: string): Promise<void> {
    await this.redis.evalFailFast(
      ZERO_RETENTION_SHORTEN_SCRIPT,
      [runtimeV2KeyFamily(runId).events],
      [String(ZERO_RETENTION_JOURNAL_KEEP_MS)],
    );
  }

  leasePreview(requestId: string, preview: string): Promise<void> {
    return this.redis.set(
      `${ZERO_RETENTION_PREVIEW_KEY_PREFIX}${requestId}`,
      preview,
      ZERO_RETENTION_PREVIEW_LEASE_SECONDS,
    );
  }

  readPreview(requestId: string): Promise<string | null> {
    return this.redis.get(`${ZERO_RETENTION_PREVIEW_KEY_PREFIX}${requestId}`);
  }

  dropPreview(requestId: string): Promise<void> {
    return this.redis.del(`${ZERO_RETENTION_PREVIEW_KEY_PREFIX}${requestId}`);
  }
}
