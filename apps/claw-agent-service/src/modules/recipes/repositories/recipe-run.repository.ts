import { type JsonValue } from '@prisma/orm-postgres/contract-types';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  RecipeRun,
  RecipeRunCreateInput,
  RecipeRunStatus,
  RecipeRunStep,
  RecipeRunStepCreateInput,
  RecipeRunStepStatus,
  RecipeRunStepUpdateInput,
  RecipeRunUpdateInput,
} from '../../../generated/prisma';

/**
 * Pure data access for `RecipeRun` + `RecipeRunStep`. No business
 * logic, no throw — services / managers decide.
 */
@Injectable()
export class RecipeRunRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createRun(data: RecipeRunCreateInput): Promise<RecipeRun> {
    return this.prisma.orm.public.RecipeRun.create(data);
  }

  async createSteps(rows: RecipeRunStepCreateInput[]): Promise<number> {
    return this.prisma.orm.public.RecipeRunStep.createAndCount(rows);
  }

  async findRunByIdForUser(id: string, userId: string): Promise<RecipeRun | null> {
    return this.prisma.orm.public.RecipeRun.where({ id, userId }).first();
  }

  /** Internal: no userId scope — use only inside the runner manager. */
  async findRunByIdInternal(id: string): Promise<(RecipeRun & { steps: RecipeRunStep[] }) | null> {
    return this.prisma.orm.public.RecipeRun.where({ id })
      .include('steps', (steps) => steps.orderBy((step) => step.stepIndex.asc()))
      .first();
  }

  async findRunWithSteps(
    id: string,
    userId: string,
  ): Promise<(RecipeRun & { steps: RecipeRunStep[] }) | null> {
    return this.prisma.orm.public.RecipeRun.where({ id, userId })
      .include('steps', (steps) => steps.orderBy((step) => step.stepIndex.asc()))
      .first();
  }

  async findStepByInvocationId(invocationId: string): Promise<RecipeRunStep | null> {
    return this.prisma.orm.public.RecipeRunStep.where({ invocationId }).first();
  }

  async findStepsForRun(recipeRunId: string): Promise<RecipeRunStep[]> {
    return this.prisma.orm.public.RecipeRunStep.where({ recipeRunId })
      .orderBy((step) => step.stepIndex.asc())
      .all();
  }

  async updateRun(id: string, data: RecipeRunUpdateInput): Promise<RecipeRun> {
    return this.prisma.orm.public.RecipeRun.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'RecipeRun'));
  }

  async updateStep(id: string, data: RecipeRunStepUpdateInput): Promise<RecipeRunStep> {
    return this.prisma.orm.public.RecipeRunStep.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'RecipeRunStep'));
  }

  /**
   * Takes a PENDING step for one caller, in a single conditional UPDATE, so two passes over a run
   * (in this process or another replica) cannot both act on it. False: somebody else has it.
   */
  async claimPendingStep(id: string): Promise<boolean> {
    const count = await this.prisma.orm.public.RecipeRunStep.where({
      id,
      status: 'PENDING',
    }).updateAndCount({ status: 'RUNNING', invocationId: null, startedAt: new Date() });
    return count === 1;
  }

  async updateStepMetadata(id: string, metadata: JsonValue): Promise<RecipeRunStep> {
    return this.prisma.orm.public.RecipeRunStep.where({ id })
      .updateFirst({ metadata })
      .then((row) => requireRow(row, 'RecipeRunStep'));
  }

  async listRunsForRecipe(
    recipeId: string,
    userId: string,
    page: number,
    pageSize: number,
  ): Promise<{ data: RecipeRun[]; total: number }> {
    const matching = this.prisma.orm.public.RecipeRun.where({ recipeId, userId });
    const [data, count] = await Promise.all([
      matching
        .orderBy((run) => run.createdAt.desc())
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .all(),
      matching.aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { data, total: count.total };
  }

  // Helpers exported as static enum types so callers don't import Prisma directly
  static readonly RUN_TERMINAL: ReadonlySet<RecipeRunStatus> = new Set<RecipeRunStatus>([
    'SUCCEEDED',
    'FAILED',
    'CANCELLED',
    'TIMED_OUT',
  ]);

  static readonly STEP_TERMINAL: ReadonlySet<RecipeRunStepStatus> = new Set<RecipeRunStepStatus>([
    'SUCCEEDED',
    'FAILED',
    'SKIPPED',
  ]);
}
