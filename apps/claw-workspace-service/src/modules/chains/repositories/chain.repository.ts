import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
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
   */
  async markOrphanedRunsAsFailed(silentSince: Date, reason: string): Promise<number> {
    const result = await this.prisma.workspaceChainRun.updateMany({
      where: {
        status: 'RUNNING',
        updatedAt: { lt: silentSince },
      },
      data: {
        status: 'FAILED',
        finishedAt: new Date(),
        error: reason,
      },
    });
    return result.count;
  }
}
