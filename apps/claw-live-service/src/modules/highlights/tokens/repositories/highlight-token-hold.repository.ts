import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { HighlightTokenHoldState } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_TOKEN_HOLD_FIELDS } from '../constants/highlight-token-hold.constants';
import type { HighlightTokenHoldRow } from '../types/highlight-token-meter.types';

/**
 * `highlight_token_holds`: what live asked auth-service to hold on a user's token window, one row
 * per call attempt. Every change of state is a conditional update, so two replicas, a sweep and a
 * replay can race and each transition still happens once. The counter is auth's, never this table.
 */
@Injectable()
export class HighlightTokenHoldRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The lease generation of a job now, or null when the job no longer exists. */
  async jobGeneration(jobId: string): Promise<number | null> {
    const job = await this.prisma.orm.public.HighlightJob.where({ id: jobId })
      .select('generation')
      .first();
    return job?.generation ?? null;
  }

  findByKey(holdKey: string): Promise<HighlightTokenHoldRow | null> {
    return this.prisma.orm.public.HighlightTokenHold.where({ holdKey })
      .select(...HIGHLIGHT_TOKEN_HOLD_FIELDS)
      .first();
  }

  /** A unique violation (a second holder of the same attempt) rejects: the caller reads it as busy. */
  create(input: {
    jobId: string;
    userId: string;
    holdKey: string;
    requestId: string;
    generation: number;
    estimatedTokens: number;
  }): Promise<HighlightTokenHoldRow> {
    return this.prisma.orm.public.HighlightTokenHold.select(...HIGHLIGHT_TOKEN_HOLD_FIELDS).create(
      input,
    );
  }

  /** Opens a RELEASED attempt again (a retry of the same request id). False when it was not RELEASED. */
  async reopen(
    id: string,
    input: { generation: number; estimatedTokens: number },
  ): Promise<boolean> {
    const count = await this.prisma.orm.public.HighlightTokenHold.where({
      id,
      state: HighlightTokenHoldState.RELEASED,
    }).updateAndCount({
      state: HighlightTokenHoldState.PENDING,
      generation: input.generation,
      estimatedTokens: input.estimatedTokens,
      heldTokens: null,
      inputTokens: null,
      outputTokens: null,
      createdAt: new Date(),
    });
    return count === 1;
  }

  /** PENDING to OPEN once auth confirmed the hold. */
  async markOpen(id: string, heldTokens: number): Promise<boolean> {
    const count = await this.prisma.orm.public.HighlightTokenHold.where({
      id,
      state: HighlightTokenHoldState.PENDING,
    }).updateAndCount({ state: HighlightTokenHoldState.OPEN, heldTokens });
    return count === 1;
  }

  /**
   * OPEN to SETTLING, with the usage, BEFORE auth is told: only the one holder that wins this
   * update records the usage, so it is never recorded twice.
   */
  async claimSettling(id: string, inputTokens: number, outputTokens: number): Promise<boolean> {
    const count = await this.prisma.orm.public.HighlightTokenHold.where({
      id,
      state: HighlightTokenHoldState.OPEN,
    }).updateAndCount({ state: HighlightTokenHoldState.SETTLING, inputTokens, outputTokens });
    return count === 1;
  }

  async markSettled(id: string): Promise<void> {
    await this.prisma.orm.public.HighlightTokenHold.where({
      id,
      state: HighlightTokenHoldState.SETTLING,
    }).updateAndCount({ state: HighlightTokenHoldState.SETTLED });
  }

  /**
   * Ends a PENDING or OPEN hold as RELEASED and says which it was: OPEN means auth counted it and
   * must be told, PENDING means nobody knows that it did, and it is left alone. Null when the hold
   * was already over.
   */
  async claimRelease(id: string): Promise<HighlightTokenHoldState | null> {
    for (const from of [HighlightTokenHoldState.OPEN, HighlightTokenHoldState.PENDING] as const) {
      const count = await this.prisma.orm.public.HighlightTokenHold.where({
        id,
        state: from,
      }).updateAndCount({ state: HighlightTokenHoldState.RELEASED });
      if (count === 1) return from;
    }
    return null;
  }

  async findOpenForJob(jobId: string): Promise<HighlightTokenHoldRow[]> {
    return this.prisma.orm.public.HighlightTokenHold.where({ jobId })
      .where((hold) =>
        hold.state.in([HighlightTokenHoldState.PENDING, HighlightTokenHoldState.OPEN]),
      )
      .select(...HIGHLIGHT_TOKEN_HOLD_FIELDS)
      .all();
  }

  /** Holds not yet ended and older than `olderThan`: candidates of the sweep. */
  async findUnended(olderThan: Date, limit: number): Promise<HighlightTokenHoldRow[]> {
    return this.prisma.orm.public.HighlightTokenHold.where((hold) =>
      and(
        hold.state.in([
          HighlightTokenHoldState.PENDING,
          HighlightTokenHoldState.OPEN,
          HighlightTokenHoldState.SETTLING,
        ]),
        hold.createdAt.lt(olderThan),
      ),
    )
      .select(...HIGHLIGHT_TOKEN_HOLD_FIELDS)
      .orderBy((hold) => hold.createdAt.asc())
      .limit(limit)
      .all();
  }

  /** Of these jobs, the ones that still exist with their status. */
  async liveJobs(jobIds: readonly string[]): Promise<Map<string, { status: string }>> {
    const jobs = await this.prisma.orm.public.HighlightJob.where((job) => job.id.in([...jobIds]))
      .select('id', 'status')
      .all();
    return new Map(jobs.map((job) => [job.id, { status: job.status }]));
  }

  /** What the gateway recorded for a request id before it could settle, if anything. */
  async findRecordedUsage(
    jobId: string,
    requestId: string,
  ): Promise<{
    inputTokens: number;
    outputTokens: number;
    provider: string;
    model: string;
  } | null> {
    const call = await this.prisma.orm.public.HighlightModelCall.where({ requestId }).first();
    if (call?.jobId !== jobId) return null;
    return {
      inputTokens: call.inputTokens ?? 0,
      outputTokens: call.outputTokens ?? 0,
      provider: call.provider,
      model: call.model,
    };
  }

  /** Deletes ended holds older than `endedBefore`. */
  async pruneEnded(endedBefore: Date): Promise<number> {
    const count = await this.prisma.orm.public.HighlightTokenHold.where((hold) =>
      and(
        hold.state.in([HighlightTokenHoldState.SETTLED, HighlightTokenHoldState.RELEASED]),
        hold.updatedAt.lt(endedBefore),
      ),
    ).deleteAndCount();
    return count;
  }
}
