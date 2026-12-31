import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  DeploymentActivationState,
  DeploymentType,
  ModalityKind,
  PrivacyClass,
  RouterProvider,
} from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  type CandidateScoreRecord,
  type ProviderAttemptRecord,
} from '../../types/router-attempt.types';
import { ModelDeploymentRepository } from '../model-deployment.repository';
import { RouterAttemptRepository } from '../router-attempt.repository';

describe.skipIf(!specDatabaseUrl)('Deployment and attempt repositories on PostgreSQL', () => {
  let deployments: ModelDeploymentRepository;
  let attempts: RouterAttemptRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    deployments = new ModelDeploymentRepository(prisma);
    attempts = new RouterAttemptRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const deploy = async (
    activationState: DeploymentActivationState,
    privacyClass: PrivacyClass = PrivacyClass.PUBLIC_OK,
    runtimeProviderKey: string | null = null,
  ): Promise<string> => {
    const modelKey = randomUUID();
    const definition = await prisma.orm.public.RouterModelRegistry.create({
      provider: 'deploy',
      modelKey,
      displayName: modelKey,
      modalitiesIn: [ModalityKind.TEXT],
    });
    const row = await prisma.orm.public.ModelDeployment.create({
      definitionId: definition.id,
      deploymentKey: modelKey,
      provider: RouterProvider.GEMINI,
      providerModelId: modelKey,
      deploymentType: DeploymentType.CLOUD_API,
      activationState,
      privacyClass,
      runtimeProviderKey,
    });
    return row.id;
  };
  const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id);

  it('offers deployments to routing by state and privacy, and to admins more widely', async () => {
    const active = await deploy(DeploymentActivationState.ACTIVE, PrivacyClass.PUBLIC_OK, 'GROQ');
    const local = await deploy(DeploymentActivationState.ACTIVE, PrivacyClass.LOCAL_ONLY);
    const retired = await deploy(DeploymentActivationState.RETIRED);

    const eligible = ids(await deployments.findEligibleForCloudRouting());
    expect(eligible).toContain(active);
    expect(eligible).not.toContain(local);
    expect(eligible).not.toContain(retired);
    const routable = await deployments.findRoutableForCloudRouting();
    expect(ids(routable)).not.toContain(retired);
    expect(routable.find((row) => row.id === active)?.modalitiesIn).toEqual([ModalityKind.TEXT]);
    const selectable = await deployments.findAllForChainSelection();
    expect(ids(selectable)).not.toContain(retired);
    expect(selectable.find((row) => row.id === active)).toMatchObject({
      provider: 'GROQ',
      isValidated: true,
    });
    expect(selectable.find((row) => row.id === local)?.provider).toBe(RouterProvider.GEMINI);
  });

  const attempt = (traceId: string, attemptOrder: number): ProviderAttemptRecord => ({
    traceId,
    decisionId: null,
    attemptOrder,
    chainEntryId: null,
    chainOrder: null,
    provider: RouterProvider.GEMINI,
    providerModelId: 'flash',
    deploymentId: null,
    succeeded: false,
    errorCode: 'TIMEOUT',
    safeMessage: null,
    wasRepair: false,
    latencyMs: 10,
    inputTokens: null,
    outputTokens: 4,
  });

  it('records a walk once, links it to its decision and reads it in order', async () => {
    const traceId = randomUUID();
    const score: CandidateScoreRecord = {
      traceId,
      decisionId: null,
      deploymentId: 'dep',
      provider: RouterProvider.GEMINI,
      providerModelId: 'flash',
      eligible: true,
      exclusionReason: null,
      score: 0.5,
      uncertainty: null,
      factors: null,
      rank: 1,
    } as CandidateScoreRecord;

    expect(await attempts.recordAttempts([])).toBe(0);
    expect(await attempts.recordCandidateScores([])).toBe(0);
    expect(await attempts.recordAttempts([attempt(traceId, 2), attempt(traceId, 1)])).toBe(2);
    expect(await attempts.recordAttempts([attempt(traceId, 1)])).toBe(0);
    expect(await attempts.recordCandidateScores([score])).toBe(1);
    expect(await attempts.recordCandidateScores([score])).toBe(0);
    await attempts.attachDecision(traceId, 'decision-1');

    expect(await attempts.findAttemptsByTrace(traceId)).toEqual([
      { ...attempt(traceId, 1), decisionId: 'decision-1' },
      { ...attempt(traceId, 2), decisionId: 'decision-1' },
    ]);
    const [scored] = await prisma.orm.public.RoutingCandidateScore.where({ traceId }).all();
    expect(scored?.decisionId).toBe('decision-1');
  });

  it('never throws when the trace cannot be written', async () => {
    const failing = connectSpecDatabase();
    await failing.close();
    const broken = new RouterAttemptRepository(failing.prisma);
    const traceId = randomUUID();

    expect(await broken.recordAttempts([attempt(traceId, 1)])).toBe(0);
    expect(
      await broken.recordCandidateScores([{ traceId } as unknown as CandidateScoreRecord]),
    ).toBe(0);
    await expect(broken.attachDecision(traceId, 'd')).resolves.toBeUndefined();
  });
});
