import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { CHAIN_STEP_INTERRUPTED_MESSAGE } from '../constants/chain-cadence.constants';
import type {
  Prisma,
  WorkspaceChain,
  WorkspaceChainRun,
  WorkspaceChainRunStep,
} from '../../../generated/prisma';

@Injectable()
export class ChainRepository {
  constructor(private readonly prisma: PrismaService) {}

  // ─── Chain definitions ──────────────────────────────────
  async listForUser(userId: string): Promise<WorkspaceChain[]> {
    return this.prisma.workspaceChain.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
  }

  async findById(id: string): Promise<WorkspaceChain | null> {
    return this.prisma.workspaceChain.findUnique({ where: { id } });
  }

  async findByName(userId: string, name: string): Promise<WorkspaceChain | null> {
    return this.prisma.workspaceChain.findUnique({
      where: { userId_name: { userId, name } },
    });
  }

  async create(data: Prisma.WorkspaceChainUncheckedCreateInput): Promise<WorkspaceChain> {
    return this.prisma.workspaceChain.create({ data });
  }

  async update(id: string, data: Prisma.WorkspaceChainUpdateInput): Promise<WorkspaceChain> {
    return this.prisma.workspaceChain.update({ where: { id }, data });
  }

  async deleteById(id: string): Promise<void> {
    await this.prisma.workspaceChain.delete({ where: { id } });
  }

  // ─── Runs ───────────────────────────────────────────────
  async createRun(data: Prisma.WorkspaceChainRunUncheckedCreateInput): Promise<WorkspaceChainRun> {
    return this.prisma.workspaceChainRun.create({ data });
  }

  async updateRun(
    id: string,
    data: Prisma.WorkspaceChainRunUpdateInput,
  ): Promise<WorkspaceChainRun> {
    return this.prisma.workspaceChainRun.update({ where: { id }, data });
  }

  // Heartbeat of a running chain; a row that is no longer RUNNING is left alone.
  async touchRunningRun(id: string): Promise<void> {
    await this.prisma.workspaceChainRun.updateMany({
      where: { id, status: 'RUNNING' },
      data: { updatedAt: new Date() },
    });
  }

  // Compare-and-set FAILED -> RUNNING. False when another resume already took the run.
  async claimFailedRunForResume(id: string): Promise<boolean> {
    const result = await this.prisma.workspaceChainRun.updateMany({
      where: { id, status: 'FAILED' },
      data: { status: 'RUNNING', error: null, finishedAt: null, wasResumed: true },
    });
    return result.count === 1;
  }

  async findRunWithSteps(
    id: string,
  ): Promise<(WorkspaceChainRun & { steps: WorkspaceChainRunStep[] }) | null> {
    return this.prisma.workspaceChainRun.findUnique({
      where: { id },
      include: { steps: { orderBy: { stepIndex: 'asc' } } },
    });
  }

  async listRunsForChain(chainId: string, limit: number): Promise<WorkspaceChainRun[]> {
    return this.prisma.workspaceChainRun.findMany({
      where: { chainId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  // ─── Run steps ──────────────────────────────────────────
  async createStep(
    data: Prisma.WorkspaceChainRunStepUncheckedCreateInput,
  ): Promise<WorkspaceChainRunStep> {
    return this.prisma.workspaceChainRunStep.create({ data });
  }

  async updateStep(
    id: string,
    data: Prisma.WorkspaceChainRunStepUpdateInput,
  ): Promise<WorkspaceChainRunStep> {
    return this.prisma.workspaceChainRunStep.update({ where: { id }, data });
  }

  /**
   * Marks FAILED the RUNNING runs whose last heartbeat (updatedAt, see
   * touchRunningRun) is older than silentSince: the process that ran them is
   * gone. startedAt is not used, because a long or resumed run is old and alive.
   * The step such a run was in is closed as interrupted in the same transaction,
   * first, while the run still matches.
   */
  async markOrphanedRunsAsFailed(silentSince: Date, reason: string): Promise<number> {
    const orphaned = { status: 'RUNNING' as const, updatedAt: { lt: silentSince } };
    const finishedAt = new Date();
    const [, runs] = await this.prisma.$transaction([
      this.prisma.workspaceChainRunStep.updateMany({
        where: { status: 'RUNNING', run: orphaned },
        data: {
          status: 'FAILED',
          error: CHAIN_STEP_INTERRUPTED_MESSAGE,
          errorClass: 'PERMANENT',
          finishedAt,
        },
      }),
      this.prisma.workspaceChainRun.updateMany({
        where: orphaned,
        data: { status: 'FAILED', finishedAt, error: reason },
      }),
    ]);
    return runs.count;
  }
}
