import { Injectable } from '@nestjs/common';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  RUNTIME_V2_READ_STEPS_SCRIPT,
  RUNTIME_V2_RECORD_STEP_SCRIPT,
} from '../constants/runtime-v2-run-totals.constants';
import type { RuntimeV2RunTotals, RuntimeV2StepUsage } from '../types/runtime-v2-run-totals.types';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import { runtimeV2StepsKey } from '../utilities/runtime-v2-key.utility';
import { runtimeV2Unavailable } from '../utilities/runtime-v2-reply.utility';
import { stepRecordOf, totalsFromStepRecords } from '../utilities/runtime-v2-run-totals.utility';

/**
 * One record per model call of a run, kept beside the run in Redis.
 *
 * Beside the run's journal rather than in it: the journal is what clients read
 * and is trimmed, while this is internal and must hold every step until the run
 * ends. Shared by every replica, so the replica that finishes the run adds up the
 * calls the others made.
 */
@Injectable()
export class RuntimeV2StepUsageStore {
  constructor(private readonly redis: RedisService) {}

  /** Writes the record of one call under `field`; the same field again changes nothing. */
  async record(
    binding: Pick<RuntimeV2BoundInput, 'runId' | 'ttlSeconds'>,
    field: string,
    usage: RuntimeV2StepUsage,
  ): Promise<void> {
    await this.evaluate(RUNTIME_V2_RECORD_STEP_SCRIPT, binding.runId, [
      field,
      stepRecordOf(usage),
      String(binding.ttlSeconds * 1_000),
    ]);
  }

  /** Every recorded call added up, or null when none was recorded (or the reply is unreadable). */
  async totals(binding: Pick<RuntimeV2BoundInput, 'runId'>): Promise<RuntimeV2RunTotals | null> {
    const reply = await this.evaluate(RUNTIME_V2_READ_STEPS_SCRIPT, binding.runId, []);
    if (!Array.isArray(reply)) return null;
    // HGETALL is a flat field, value, field, value list: the values are the odd places.
    const records = reply.filter(
      (entry, index): entry is string => index % 2 === 1 && typeof entry === 'string',
    );
    return totalsFromStepRecords(records);
  }

  private async evaluate(
    script: string,
    runId: string,
    arguments_: readonly string[],
  ): Promise<unknown> {
    try {
      return await this.redis.evalFailFast(script, [runtimeV2StepsKey(runId)], arguments_);
    } catch {
      // The client message stays opaque; the caller logs and carries on.
      throw runtimeV2Unavailable();
    }
  }
}
