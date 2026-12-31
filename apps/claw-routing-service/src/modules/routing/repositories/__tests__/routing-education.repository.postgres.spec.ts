import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RoutingMode } from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  type CommitCalibrationBatchInput,
  type CreateRoutingOutcomeInput,
  type RouterModelProfileRecord,
  type RouterTopicProfileRecord,
} from '../../types/routing-education.types';
import { RoutingEducationRepository } from '../routing-education.repository';

// The only spec that writes calibration snapshots and the live profile tables.
describe.skipIf(!specDatabaseUrl)('RoutingEducationRepository on PostgreSQL', () => {
  let repository: RoutingEducationRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new RoutingEducationRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const decide = (messageId: string): Promise<{ id: string; threadId: string }> =>
    prisma.orm.public.RoutingDecision.create({
      messageId,
      threadId: randomUUID(),
      selectedProvider: 'GEMINI',
      selectedModel: 'flash',
      routingMode: RoutingMode.AUTO,
      reasonTags: [],
    });
  const outcome = (decision: { id: string; threadId: string }): CreateRoutingOutcomeInput => ({
    routingDecisionId: decision.id,
    threadId: decision.threadId,
    finalExecutionProvider: 'GEMINI',
    finalExecutionModel: 'flash',
    executionStatus: 'SUCCEEDED',
    executionSuccess: true,
  });
  const model = (name: string, score: number): RouterModelProfileRecord => ({
    provider: 'GEMINI',
    model: name,
    taskFamily: 'coding',
    topicKey: 'all',
    routeCount: 3,
    successRate: 0.9,
    thumbsUpRate: 0.1,
    thumbsDownRate: 0,
    judgeVerifiedRate: 0,
    judgeRevisedRate: 0,
    judgeEscalatedRate: 0,
    averageLatencyMs: 100,
    averageCostEstimate: 0.001,
    fallbackSuccessRate: 0,
    hallucinationRiskScore: 0,
    calibrationTrustScore: 1,
    weightedSuccessScore: score,
    weightedDissatisfactionScore: 0,
    sampleSize: 3,
    confidenceInProfile: 0.5,
    scoreVersion: null,
    successRateLowerBound: null,
    successRateUpperBound: 0.95,
    evaluatorVersions: [],
  });
  const topic = (taskFamily: string): RouterTopicProfileRecord => ({
    taskFamily,
    topicKey: 'all',
    bestProvider: null,
    bestModel: null,
    routeCount: 1,
    successRate: 1,
    thumbsUpRate: 0,
    thumbsDownRate: 0,
    judgeVerifiedRate: 0,
    judgeEscalatedRate: 0,
    fallbackSuccessRate: 0,
    weightedSuccessScore: 0.4,
    ambiguityScore: 0.2,
    confidenceInProfile: 0.3,
    scoreVersion: null,
    successRateLowerBound: null,
    successRateUpperBound: null,
    evaluatorVersions: [],
  });
  const batch = (
    version: string,
    models: RouterModelProfileRecord[],
  ): CommitCalibrationBatchInput => ({
    version,
    windowDays: 30,
    summary: { decisions: 1 },
    promptHints: { hints: [] },
    modelProfiles: [],
    topicProfiles: [],
    modelProfileRows: models,
    topicProfileRows: [topic('coding')],
  });

  it('upserts one outcome per decision and finds the decision by either message', async () => {
    const messageId = randomUUID();
    const assistantMessageId = randomUUID();
    const decision = await decide(messageId);
    const first = await repository.upsertOutcomeRecord(outcome(decision));
    const second = await repository.upsertOutcomeRecord({
      ...outcome(decision),
      assistantMessageId,
      actualCostEstimate: 0.25,
      judgeOutcome: 'VERIFIED',
      issueTags: ['slow'],
    });
    await repository.createFeedbackRecord({
      routingDecisionId: decision.id,
      messageId,
      threadId: decision.threadId,
      feedbackValue: 'POSITIVE',
    });

    expect(first).toMatchObject({ finalStatus: 'completed', judgeOutcome: 'NONE', issueTags: [] });
    expect(second).toMatchObject({ id: first.id, issueTags: ['slow'] });
    expect(Number(second.actualCostEstimate)).toBe(0.25);
    const byMessage = await repository.findDecisionByMessageId(messageId);
    const byAnswer = await repository.findDecisionByAssistantMessageId(assistantMessageId);
    expect(byAnswer?.id).toBe(decision.id);
    expect(byMessage?.outcomes).toHaveLength(1);
    expect(byMessage?.feedbackRecords).toMatchObject([{ source: 'thumbs' }]);
    expect(Number(byMessage?.feedbackRecords[0]?.weight)).toBe(1);
    expect(await repository.findDecisionByAssistantMessageId(randomUUID())).toBeNull();
    expect((await repository.findEducationWindow(1)).map((row) => row.id)).toContain(decision.id);
  });

  it('replaces the live profiles per commit and restores an earlier snapshot', async () => {
    const [v1, v2] = [randomUUID(), randomUUID()];
    await repository.commitCalibrationBatch(batch(v1, [model('a', 0.2), model('b', 0.8)]));

    expect((await repository.listModelProfiles('coding')).map((row) => row.model)).toEqual([
      'b',
      'a',
    ]);
    expect((await repository.findBestModelProfile('coding'))?.model).toBe('b');
    expect(await repository.findModelProfile('GEMINI', 'a', 'coding')).toMatchObject({
      successRateLowerBound: null,
    });

    await repository.commitCalibrationBatch(batch(v2, [model('c', 0.5)]));

    expect((await repository.listModelProfiles()).map((row) => row.model)).toEqual(['c']);
    expect((await repository.listTopicProfiles()).map((row) => row.taskFamily)).toEqual(['coding']);
    expect(await repository.listTopicProfiles('writing')).toEqual([]);
    expect((await repository.getLatestCalibrationSnapshot())?.version).toBe(v2);
    expect((await repository.getPreviousCalibrationSnapshot())?.version).toBe(v1);
    expect((await repository.getCalibrationSnapshotByVersion(v1))?.active).toBe(false);

    await repository.restoreCalibrationSnapshot({
      version: v1,
      modelProfileRows: [model('a', 0.2)],
      topicProfileRows: [],
    });

    expect((await repository.getLatestCalibrationSnapshot())?.version).toBe(v1);
    expect((await repository.listModelProfiles()).map((row) => row.model)).toEqual(['a']);
    expect(await repository.listTopicProfiles()).toEqual([]);
  });

  it('keeps the previous calibration when a commit fails', async () => {
    const version = randomUUID();
    await repository.commitCalibrationBatch(batch(version, [model('kept', 0.5)]));

    await expect(
      repository.commitCalibrationBatch(
        batch(randomUUID(), [model('dup', 0.1), model('dup', 0.1)]),
      ),
    ).rejects.toThrow(/duplicate|unique/i);

    expect((await repository.getLatestCalibrationSnapshot())?.version).toBe(version);
    expect((await repository.listModelProfiles()).map((row) => row.model)).toEqual(['kept']);
  });

  it('upserts a workspace prior in place', async () => {
    const workspaceId = randomUUID();
    const prior = {
      workspaceId,
      provider: 'GEMINI',
      model: 'flash',
      taskFamily: 'coding',
      routeCount: 1,
      successRate: 0.5,
      confidenceInPrior: 0.1,
      scoreVersion: null,
    };
    const first = await repository.upsertWorkspacePrior(prior);
    await repository.upsertWorkspacePrior({ ...prior, routeCount: 2, successRate: 0.75 });

    const found = await repository.findWorkspacePrior(workspaceId, 'GEMINI', 'flash', 'coding');
    expect(found).toMatchObject({ id: first.id, routeCount: 2 });
    expect(Number(found?.successRate)).toBe(0.75);
  });
});
