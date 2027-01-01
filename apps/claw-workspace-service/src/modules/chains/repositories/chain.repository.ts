import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { CHAIN_STEP_INTERRUPTED_MESSAGE } from '../constants/chain-cadence.constants';
import type {
  WorkspaceChain,
  WorkspaceChainCreateInput,
  WorkspaceChainRun,
  WorkspaceChainRunCreateInput,
  WorkspaceChainRunStep,
  WorkspaceChainRunStepCreateInput,
  WorkspaceChainRunStepUpdateInput,
  WorkspaceChainRunUpdateInput,
  WorkspaceChainUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class ChainRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Chain definitions ──────────────────────────────────
  async listForUser(userId: string): Promise<WorkspaceChain[]> {
    return this.prisma.orm.public.WorkspaceChain.where({ userId })
      .orderBy((chain) => chain.name.asc())
      .all();
  }

  async findById(id: string): Promise<WorkspaceChain | null> {
    return this.prisma.orm.public.WorkspaceChain.where({ id }).first();
  }

  async findByName(userId: string, name: string): Promise<WorkspaceChain | null> {
    return this.prisma.orm.public.WorkspaceChain.where({ userId, name }).first();
  }

  async create(data: WorkspaceChainCreateInput): Promise<WorkspaceChain> {
    return this.prisma.orm.public.WorkspaceChain.create(data);
  }

  /** `bumpVersion` adds one to the stored version in the same statement as the change. */
  async update(
    id: string,
    data: WorkspaceChainUpdateInput,
    options: { bumpVersion: boolean } = { bumpVersion: false },
  ): Promise<WorkspaceChain> {
    const row = await this.prisma.orm.public.WorkspaceChain.where({ id }).updateFirst(
      options.bumpVersion
        ? (chain, { fns }) => ({
            ...data,
            version: fns.raw`${chain.version} + 1`.returns('pg/int4@1'),
          })
        : data,
    );
    return requireRow(row, 'WorkspaceChain');
  }

  async deleteById(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.WorkspaceChain.where({ id }).deleteFirst(),
      'WorkspaceChain',
    );
  }

  // ─── Runs ───────────────────────────────────────────────
  async createRun(data: WorkspaceChainRunCreateInput): Promise<WorkspaceChainRun> {
    return this.prisma.orm.public.WorkspaceChainRun.create(data);
  }

  async updateRun(id: string, data: WorkspaceChainRunUpdateInput): Promise<WorkspaceChainRun> {
    return this.prisma.orm.public.WorkspaceChainRun.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'WorkspaceChainRun'));
  }

  // Heartbeat of a running chain; a row that is no longer RUNNING is left alone.
  async touchRunningRun(id: string): Promise<void> {
    await this.prisma.orm.public.WorkspaceChainRun.where({ id, status: 'RUNNING' }).updateAndCount({
      updatedAt: new Date(),
    });
  }

  // Compare-and-set FAILED -> RUNNING. False when another resume already took the run.
  async claimFailedRunForResume(id: string): Promise<boolean> {
    const result = await this.prisma.orm.public.WorkspaceChainRun.where({
      id,
      status: 'FAILED',
    }).updateAndCount({ status: 'RUNNING', error: null, finishedAt: null, wasResumed: true });
    return result === 1;
  }

  async findRunWithSteps(
    id: string,
  ): Promise<(WorkspaceChainRun & { steps: WorkspaceChainRunStep[] }) | null> {
    return this.prisma.orm.public.WorkspaceChainRun.where({ id })
      .include('steps', (steps) => steps.orderBy((step) => step.stepIndex.asc()))
      .first();
  }

  async listRunsForChain(chainId: string, limit: number): Promise<WorkspaceChainRun[]> {
    return this.prisma.orm.public.WorkspaceChainRun.where({ chainId })
      .orderBy((run) => run.createdAt.desc())
      .limit(limit)
      .all();
  }

  // ─── Run steps ──────────────────────────────────────────
  async createStep(data: WorkspaceChainRunStepCreateInput): Promise<WorkspaceChainRunStep> {
    return this.prisma.orm.public.WorkspaceChainRunStep.create(data);
  }

  async updateStep(
    id: string,
    data: WorkspaceChainRunStepUpdateInput,
  ): Promise<WorkspaceChainRunStep> {
    return this.prisma.orm.public.WorkspaceChainRunStep.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'WorkspaceChainRunStep'));
  }

  /**
   * Marks FAILED the RUNNING runs whose last heartbeat (updatedAt, see
   * touchRunningRun) is older than silentSince: the process that ran them is
   * gone. startedAt is not used, because a long or resumed run is old and alive.
   * The step such a run was in is closed as interrupted in the same transaction,
   * first, while the run still matches.
   */
  async markOrphanedRunsAsFailed(silentSince: Date, reason: string): Promise<number> {
    const finishedAt = new Date();
    return this.prisma.transaction(async (transaction) => {
      await transaction.orm.public.WorkspaceChainRunStep.where({ status: 'RUNNING' })
        .where((step) =>
          step.run.some((run) => and(run.status.eq('RUNNING'), run.updatedAt.lt(silentSince))),
        )
        .updateAndCount({
          status: 'FAILED',
          error: CHAIN_STEP_INTERRUPTED_MESSAGE,
          errorClass: 'PERMANENT',
          finishedAt,
        });
      return transaction.orm.public.WorkspaceChainRun.where({ status: 'RUNNING' })
        .where((run) => run.updatedAt.lt(silentSince))
        .updateAndCount({ status: 'FAILED', finishedAt, error: reason });
    });
  }
}
