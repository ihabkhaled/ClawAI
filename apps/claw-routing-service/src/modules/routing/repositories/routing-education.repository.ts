import { all } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import {
  type RouterModelProfile,
  type RouterTopicProfile,
  type RouterWorkspacePrior,
  type RoutingCalibrationSnapshot,
  type RoutingFeedbackRecord,
  type RoutingOutcomeRecord,
} from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { acquireTransactionLock } from '../../../common/utilities/advisory-lock.utility';
import { toDecimal, withDecimals } from '../../../common/utilities/decimal.utility';
import {
  MODEL_PROFILE_DECIMAL_FIELDS,
  TOPIC_PROFILE_DECIMAL_FIELDS,
} from '../constants/routing-decimal-columns.constants';
import {
  CALIBRATION_COMMIT_LOCK_KEY,
  CALIBRATION_COMMIT_TRANSACTION_TIMEOUT_MS,
} from '../constants/routing-education.constants';
import type {
  CommitCalibrationBatchInput,
  CreateRoutingFeedbackInput,
  CreateRoutingOutcomeInput,
  RouterModelProfileRecord,
  RouterTopicProfileRecord,
  RoutingDecisionWithEducation,
} from '../types/routing-education.types';

@Injectable()
export class RoutingEducationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findDecisionByMessageId(messageId: string): Promise<RoutingDecisionWithEducation | null> {
    return this.prisma.orm.public.RoutingDecision.where({ messageId })
      .include('outcomes')
      .include('feedbackRecords')
      .orderBy((decision) => decision.createdAt.desc())
      .first();
  }

  async findDecisionByAssistantMessageId(
    assistantMessageId: string,
  ): Promise<RoutingDecisionWithEducation | null> {
    return this.prisma.orm.public.RoutingDecision.where((decision) =>
      decision.outcomes.some({
        assistantMessageId,
      }),
    )
      .include('outcomes')
      .include('feedbackRecords')
      .orderBy((decision) => decision.createdAt.desc())
      .first();
  }

  async upsertOutcomeRecord(input: CreateRoutingOutcomeInput): Promise<RoutingOutcomeRecord> {
    return this.prisma.orm.public.RoutingOutcomeRecord.upsert({
      create: {
        routingDecisionId: input.routingDecisionId,
        messageId: input.messageId ?? null,
        assistantMessageId: input.assistantMessageId ?? null,
        threadId: input.threadId,
        finalExecutionProvider: input.finalExecutionProvider,
        finalExecutionModel: input.finalExecutionModel,
        executionStatus: input.executionStatus,
        executionSuccess: input.executionSuccess,
        actualLatencyMs: input.actualLatencyMs ?? null,
        actualCostEstimate: toDecimal(input.actualCostEstimate ?? null),
        finalStatus: input.finalStatus ?? 'completed',
        fallbackUsed: input.fallbackUsed ?? false,
        judgeOutcome: input.judgeOutcome ?? 'NONE',
        judgeConfidence: toDecimal(input.judgeConfidence ?? null),
        criticScore: toDecimal(input.criticScore ?? null),
        issueTags: input.issueTags ?? [],
        revised: input.revised ?? false,
        escalated: input.escalated ?? false,
        followUpSignal: input.followUpSignal ?? null,
        evaluatorVersion: input.evaluatorVersion ?? null,
        workspaceId: input.workspaceId ?? null,
      },
      update: {
        messageId: input.messageId ?? null,
        assistantMessageId: input.assistantMessageId ?? null,
        threadId: input.threadId,
        finalExecutionProvider: input.finalExecutionProvider,
        finalExecutionModel: input.finalExecutionModel,
        executionStatus: input.executionStatus,
        executionSuccess: input.executionSuccess,
        actualLatencyMs: input.actualLatencyMs ?? null,
        actualCostEstimate: toDecimal(input.actualCostEstimate ?? null),
        finalStatus: input.finalStatus ?? 'completed',
        fallbackUsed: input.fallbackUsed ?? false,
        judgeOutcome: input.judgeOutcome ?? 'NONE',
        judgeConfidence: toDecimal(input.judgeConfidence ?? null),
        criticScore: toDecimal(input.criticScore ?? null),
        issueTags: input.issueTags ?? [],
        revised: input.revised ?? false,
        escalated: input.escalated ?? false,
        followUpSignal: input.followUpSignal ?? null,
        evaluatorVersion: input.evaluatorVersion ?? null,
        workspaceId: input.workspaceId ?? null,
      },
      conflictOn: ['routingDecisionId'],
    });
  }

  async createFeedbackRecord(input: CreateRoutingFeedbackInput): Promise<RoutingFeedbackRecord> {
    return this.prisma.orm.public.RoutingFeedbackRecord.create({
      routingDecisionId: input.routingDecisionId ?? null,
      messageId: input.messageId,
      threadId: input.threadId,
      assistantMessageId: input.assistantMessageId ?? null,
      feedbackValue: input.feedbackValue,
      source: input.source ?? 'thumbs',
      weight: toDecimal(input.weight ?? 1),
      taskFamily: input.taskFamily ?? null,
    });
  }

  async findEducationWindow(windowDays: number): Promise<RoutingDecisionWithEducation[]> {
    const since = new Date(Date.now() - windowDays * 86_400_000);
    return this.prisma.orm.public.RoutingDecision.where((decision) => decision.createdAt.gte(since))
      .include('outcomes')
      .include('feedbackRecords')
      .orderBy((decision) => decision.createdAt.desc())
      .all();
  }

  /**
   * V5 learning evolution (ADR-069) — batch recalibration first, rollback.
   *
   * Writes the full computed batch (snapshot row with its own copy of the
   * profile arrays, plus the promoted live profile tables) as a single
   * atomic transaction. If any step fails, nothing changes — the previous
   * calibration stays active and the live tables stay untouched, so a
   * failed recalibration never leaves a snapshot with no matching live data
   * or live data with no recorded version.
   */
  async commitCalibrationBatch(
    input: CommitCalibrationBatchInput,
  ): Promise<RoutingCalibrationSnapshot> {
    const now = new Date();
    // Serialise the whole replace. See CALIBRATION_COMMIT_LOCK_KEY: the
    // delete-then-insert below races itself under concurrent rebuilds and the
    // resulting unique violation takes the process down. The lock is transaction-scoped,
    // so it is released on COMMIT or ROLLBACK without any cleanup path.
    return this.prisma.transaction(
      async (tx) => {
        await acquireTransactionLock(tx, CALIBRATION_COMMIT_LOCK_KEY);
        await tx.orm.public.RoutingCalibrationSnapshot.where({ active: true }).updateAndCount({
          active: false,
        });
        const snapshot = await tx.orm.public.RoutingCalibrationSnapshot.create({
          version: input.version,
          windowDays: input.windowDays,
          summary: input.summary,
          promptHints: input.promptHints,
          modelProfiles: input.modelProfiles,
          topicProfiles: input.topicProfiles,
          active: true,
        });
        await this.replaceProfiles(tx, input.modelProfileRows, input.topicProfileRows, now);
        return snapshot;
      },
      { timeout: CALIBRATION_COMMIT_TRANSACTION_TIMEOUT_MS },
    );
  }

  /**
   * V5 learning evolution (ADR-069) — rollback. Restores a previously
   * committed snapshot's own archived profile rows to the live serving
   * tables and reactivates that snapshot, without recomputing anything from
   * raw RoutingOutcomeRecord/RoutingFeedbackRecord history.
   */
  async restoreCalibrationSnapshot(input: {
    version: string;
    modelProfileRows: RouterModelProfileRecord[];
    topicProfileRows: RouterTopicProfileRecord[];
  }): Promise<void> {
    const now = new Date();
    // Same lock as the commit path: a rollback replaces the same live tables
    // the same way, so it must not interleave with a concurrent rebuild either.
    await this.prisma.transaction(
      async (tx) => {
        await acquireTransactionLock(tx, CALIBRATION_COMMIT_LOCK_KEY);
        await tx.orm.public.RoutingCalibrationSnapshot.where({ active: true }).updateAndCount({
          active: false,
        });
        await tx.orm.public.RoutingCalibrationSnapshot.where({
          version: input.version,
        }).updateAndCount({ active: true });
        await this.replaceProfiles(tx, input.modelProfileRows, input.topicProfileRows, now);
      },
      { timeout: CALIBRATION_COMMIT_TRANSACTION_TIMEOUT_MS },
    );
  }

  private async replaceProfiles(
    tx: PrismaSession,
    modelRows: RouterModelProfileRecord[],
    topicRows: RouterTopicProfileRecord[],
    now: Date,
  ): Promise<void> {
    await tx.orm.public.RouterModelProfile.where(all()).deleteAndCount();
    await tx.orm.public.RouterModelProfile.createAndCount(
      modelRows.map((record) => ({
        ...withDecimals(record, MODEL_PROFILE_DECIMAL_FIELDS),
        lastUpdated: now,
      })),
    );
    await tx.orm.public.RouterTopicProfile.where(all()).deleteAndCount();
    await tx.orm.public.RouterTopicProfile.createAndCount(
      topicRows.map((record) => ({
        ...withDecimals(record, TOPIC_PROFILE_DECIMAL_FIELDS),
        lastUpdated: now,
      })),
    );
  }

  async getLatestCalibrationSnapshot(): Promise<RoutingCalibrationSnapshot | null> {
    return this.prisma.orm.public.RoutingCalibrationSnapshot.where({ active: true })
      .orderBy((snapshot) => snapshot.generatedAt.desc())
      .first();
  }

  async getCalibrationSnapshotByVersion(
    version: string,
  ): Promise<RoutingCalibrationSnapshot | null> {
    return this.prisma.orm.public.RoutingCalibrationSnapshot.where({ version })
      .orderBy((snapshot) => snapshot.generatedAt.desc())
      .first();
  }

  /** The snapshot immediately before the currently active one, if any. */
  async getPreviousCalibrationSnapshot(): Promise<RoutingCalibrationSnapshot | null> {
    const recent = await this.prisma.orm.public.RoutingCalibrationSnapshot.orderBy((snapshot) =>
      snapshot.generatedAt.desc(),
    )
      .limit(2)
      .all();
    return recent[1] ?? null;
  }

  async listModelProfiles(taskFamily?: string, limit = 25): Promise<RouterModelProfile[]> {
    return this.prisma.orm.public.RouterModelProfile.with((query) =>
      taskFamily ? query.where({ taskFamily }) : query,
    )
      .orderBy([
        (profile) => profile.weightedSuccessScore.desc(),
        (profile) => profile.confidenceInProfile.desc(),
      ])
      .limit(limit)
      .all();
  }

  async listTopicProfiles(taskFamily?: string, limit = 25): Promise<RouterTopicProfile[]> {
    return this.prisma.orm.public.RouterTopicProfile.with((query) =>
      taskFamily ? query.where({ taskFamily }) : query,
    )
      .orderBy([
        (profile) => profile.weightedSuccessScore.desc(),
        (profile) => profile.confidenceInProfile.desc(),
      ])
      .limit(limit)
      .all();
  }

  async findBestModelProfile(taskFamily: string): Promise<RouterModelProfile | null> {
    return this.prisma.orm.public.RouterModelProfile.where({ taskFamily })
      .orderBy([
        (profile) => profile.weightedSuccessScore.desc(),
        (profile) => profile.confidenceInProfile.desc(),
      ])
      .first();
  }

  async findModelProfile(
    provider: string,
    model: string,
    taskFamily: string,
  ): Promise<RouterModelProfile | null> {
    return this.prisma.orm.public.RouterModelProfile.where({ provider, model, taskFamily }).first();
  }

  // V6 learning evolution (ADR-070) ───────────────────────────────────────

  async findWorkspacePrior(
    workspaceId: string,
    provider: string,
    model: string,
    taskFamily: string,
  ): Promise<RouterWorkspacePrior | null> {
    return this.prisma.orm.public.RouterWorkspacePrior.where({
      workspaceId,
      provider,
      model,
      taskFamily,
    }).first();
  }

  /**
   * Incremental upsert, not a batch rebuild like the global tier's
   * rebuildCalibrationSnapshot(). A workspace prior is a lighter-weight
   * secondary signal (ADR-070) — a full versioned-snapshot/rollback
   * architecture per workspace is unwarranted scope for what this batch
   * delivers; the global tier's rollback already covers the calibration
   * that matters for every request, workspace-personalized or not.
   */
  async upsertWorkspacePrior(input: {
    workspaceId: string;
    provider: string;
    model: string;
    taskFamily: string;
    routeCount: number;
    successRate: number;
    confidenceInPrior: number;
    scoreVersion: string | null;
  }): Promise<RouterWorkspacePrior> {
    return this.prisma.orm.public.RouterWorkspacePrior.upsert({
      create: {
        workspaceId: input.workspaceId,
        provider: input.provider,
        model: input.model,
        taskFamily: input.taskFamily,
        routeCount: input.routeCount,
        successRate: toDecimal(input.successRate),
        confidenceInPrior: toDecimal(input.confidenceInPrior),
        scoreVersion: input.scoreVersion,
      },
      update: {
        routeCount: input.routeCount,
        successRate: toDecimal(input.successRate),
        confidenceInPrior: toDecimal(input.confidenceInPrior),
        scoreVersion: input.scoreVersion,
      },
      conflictOn: ['workspaceId', 'provider', 'model', 'taskFamily'],
    });
  }
}
