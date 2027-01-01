import { and } from '@prisma/orm-postgres/orm-client';
import { isUniqueViolation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  STEP_APPEND_MAX_RETRIES,
  STEP_LIST_MAX,
  STEP_ROW_COLUMNS,
} from '../constants/step-recorder.constants';
import type { CandidateHealth } from '../types/healing.types';
import type { StepAppendData, StepRow } from '../types/step-recorder.types';
import { candidateKey } from '../utilities/healing-candidates.utility';
import { classifyFailure } from '../utilities/classify-failure.utility';
import { MODEL_SPECIFIC_CLASSES } from '../constants/healing.constants';

@Injectable()
export class GenerationStepsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Appends with the next per-job sequence number. Parallel authors can race for the same
   * number, so a unique violation retries with a fresh read.
   */
  async append(jobId: string, data: StepAppendData): Promise<boolean> {
    for (let attempt = 0; attempt < STEP_APPEND_MAX_RETRIES; attempt += 1) {
      const last = await this.prisma.orm.public.ThreadGenerationStep.where({ jobId })
        .select('seq')
        .orderBy((step) => step.seq.desc())
        .first();
      try {
        await this.prisma.orm.public.ThreadGenerationStep.create({
          jobId,
          seq: (last?.seq ?? 0) + 1,
          ...data,
        });
        return true;
      } catch (error: unknown) {
        // Only a sequence race is worth another read; any other failure is reported as not stored.
        if (!isUniqueViolation(error)) return false;
      }
    }
    return false;
  }

  /** Model calls that ended well or badly since `since`, counted per provider/model (ADR-181). */
  async recentModelHealth(since: Date): Promise<Map<string, CandidateHealth>> {
    const rows = await this.prisma.orm.public.ThreadGenerationStep.where((step) =>
      and(
        step.at.gte(since),
        step.roleKind.neq('SYSTEM'),
        step.outcome.in(['SUCCEEDED', 'FAILED']),
        step.provider.isNotNull(),
        step.model.isNotNull(),
      ),
    )
      .groupBy('provider', 'model', 'outcome')
      .aggregate((agg) => ({ total: agg.count() }));
    const health = new Map<string, CandidateHealth>();
    for (const row of rows) {
      if (row.provider === null || row.model === null) continue;
      const key = candidateKey({ provider: row.provider, model: row.model });
      const entry = health.get(key) ?? { ok: 0, failed: 0 };
      if (row.outcome === 'SUCCEEDED') entry.ok += row.total;
      else entry.failed += row.total;
      health.set(key, entry);
    }
    return health;
  }

  /**
   * `provider/model` keys that failed this role for the model's own reasons (a refused reply, a
   * rejected request, a window overflow, no price) and never succeeded for it afterwards.
   */
  async modelSpecificFailures(jobId: string, roleId: string): Promise<Set<string>> {
    const rows = await this.prisma.orm.public.ThreadGenerationStep.where({ jobId, roleId })
      .where((step) =>
        and(
          step.outcome.in(['SUCCEEDED', 'FAILED']),
          step.provider.isNotNull(),
          step.model.isNotNull(),
        ),
      )
      .select('provider', 'model', 'outcome', 'code', 'httpStatus')
      .orderBy((step) => step.seq.asc())
      .all();
    const failed = new Set<string>();
    for (const row of rows) {
      if (row.provider === null || row.model === null) continue;
      const key = candidateKey({ provider: row.provider, model: row.model });
      if (row.outcome === 'SUCCEEDED') {
        failed.delete(key);
      } else if (
        MODEL_SPECIFIC_CLASSES.has(
          classifyFailure({ code: row.code ?? '', httpStatus: row.httpStatus }).failureClass,
        )
      ) {
        failed.add(key);
      }
    }
    return failed;
  }

  /** Oldest step plus the newest ones, so a very long job still shows how it began and ended. */
  async list(jobId: string): Promise<StepRow[]> {
    const latest = await this.prisma.orm.public.ThreadGenerationStep.where({ jobId })
      .select(...STEP_ROW_COLUMNS)
      .orderBy((step) => step.seq.desc())
      .limit(STEP_LIST_MAX)
      .all();
    const newest: StepRow[] = [...latest].reverse();
    if (newest.length < STEP_LIST_MAX) return newest;
    const first = await this.prisma.orm.public.ThreadGenerationStep.where({ jobId })
      .select(...STEP_ROW_COLUMNS)
      .orderBy((step) => step.seq.asc())
      .first();
    const oldestKept = newest[0];
    return first && oldestKept && first.seq !== oldestKept.seq
      ? [first, ...newest.slice(1)]
      : newest;
  }
}
