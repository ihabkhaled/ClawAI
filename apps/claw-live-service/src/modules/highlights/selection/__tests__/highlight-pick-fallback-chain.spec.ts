// ADR-255 across the whole chain: the real HighlightsModule runs a Free job through all eleven
// stages. Below the judge and copy handlers the REAL model gateway, fallback manager, candidate
// rules, picked-call and platform-pick managers run; only the edges are faked (chat-service, the
// catalog, prices, the call and replacement tables, the daily budget). Models fail the way chat
// reports it: a provider that rate-limits (CLOUD_PROVIDER_UNAVAILABLE), a reply nobody can read.
import 'reflect-metadata';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { EntitlementsModule } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  type HighlightPlanPolicy,
  type HighlightPolicyConfig,
  HighlightStage,
  ModelCostClass,
} from '@claw/shared-types';
import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';

import { AppConfig } from '../../../../app/config/app.config';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { LivePolicyService } from '../../../policy/services/live-policy.service';
import { HighlightTranscriptionClient } from '../../analysis/clients/highlight-transcription.client';
import { HighlightSpendRecoveryService } from '../../billing/services/highlight-spend-recovery.service';
import { highlightCallMaxMicroUsd } from '../../billing/utilities/highlight-call-cost.utility';
import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_SOURCE_SCAN_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import { HIGHLIGHT_CLIP_STORE_ROOT } from '../../delivery/constants/highlight-delivery.constants';
import {
  HIGHLIGHT_ENGINE_TIMINGS,
  HIGHLIGHT_HEARTBEAT_FILE_PATH,
} from '../../engine/constants/highlight-engine-runtime.constants';
import { HighlightsModule } from '../../highlights.module';
import { hashingScanner } from '../../media/__tests__/support/hashing-scanner';
import { HighlightFinishedPublisherService } from '../../jobs/services/highlight-finished-publisher.service';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { HighlightMediaToolService } from '../../media/services/highlight-media-tool.service';
import { HighlightSourceProbeService } from '../../media/services/highlight-source-probe.service';
import { HighlightAbsorbedCostManager } from '../../models/managers/highlight-absorbed-cost.manager';
import { HighlightPickCandidateManager } from '../../models/managers/highlight-pick-candidate.manager';
import { HighlightPickFallbackManager } from '../../models/managers/highlight-pick-fallback.manager';
import { HighlightPickedCallManager } from '../../models/managers/highlight-picked-call.manager';
import { HighlightPlatformPickManager } from '../../models/managers/highlight-platform-pick.manager';
import { HighlightModelGatewayService } from '../../models/services/highlight-model-gateway.service';
import type { HighlightPickReplacementRecord } from '../../models/types/highlight-fallback.types';
import { highlightStatusOutcome } from '../../models/utilities/highlight-call-failure.utility';
import { HighlightFfmpegManager } from '../../render/managers/highlight-ffmpeg.manager';
import { HighlightEventBusService } from '../../realtime/services/highlight-event-bus.service';
import { HighlightResearchClient } from '../../research/clients/highlight-research.client';
import { HIGHLIGHT_VOLUME_ROOT } from '../../retention/constants/highlight-retention.constants';
import { HighlightRowSweeperService } from '../../retention/services/highlight-row-sweeper.service';
import { HighlightWorkSweeperService } from '../../retention/services/highlight-work-sweeper.service';
import { HighlightJobRepository } from '../../jobs/repositories/highlight-job.repository';
import { HighlightUploaderService } from '../../youtube/services/highlight-uploader.service';
import type { HighlightTokenMeterPort } from '../../contracts/ports/highlight-token-meter.port';
import { HighlightTokenMeterManager } from '../../tokens/managers/highlight-token-meter.manager';
import {
  FakeAuthWindows,
  MemoryTokenHolds,
} from '../../tokens/__tests__/support/highlight-token-hold.memory';
import { fakeTokenMeter } from '../../tokens/__tests__/support/highlight-token-meter.fake';
import { CHAIN_DURATION_MS, HighlightChainWorld } from './support/highlight-chain-fakes';
import { HighlightChainPrisma } from './support/highlight-chain-prisma';
import { passThroughPickLease } from '../../tokens/__tests__/support/highlight-pick-lease.fake';

const PLAN: HighlightPlanPolicy = {
  enabled: true,
  jobsPerMonth: null,
  jobsPerDay: 9,
  concurrentJobs: 1,
  maxSourceSeconds: 7_200,
  maxClips: 20,
  maxOutputHeight: 1_080,
  priceMicroUsdPerSourceMinute: 12_000,
  priceMicroUsdPerRendition: 30_000,
  maxStoredBytes: 10_000_000_000,
};

const POLICY = {
  featureEnabled: true,
  killSwitch: false,
  deniedPlatforms: [],
  workerSlots: 1,
  minJudgeModels: 2,
  ffmpegThreads: 2,
  maxSourceHeight: 1_080,
  maxSourceBytes: 1_000_000_000,
  diskBudgetBytes: 100_000_000_000,
  minFreeDiskBytes: 0,
  sourceRetentionHours: 24,
  clipRetentionDays: 7,
  jobMaxRunHours: 24,
  plans: { free: PLAN },
  defaultPlan: { ...PLAN, enabled: false },
  platformModelChains: { vision: [], text: [] },
} as unknown as HighlightPolicyConfig;

const RATE = {
  rates: {
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    costClass: ModelCostClass.CHEAP,
  },
  isPriced: true,
  isFallbackRate: false,
} as unknown as HighlightModelRate;

type Behaviour = 'ok' | 'down' | 'garbage';
type Dial = { jobId: string; model: string; workflow: string; requestId: string };

const database = new HighlightChainPrisma();
const prisma = database.client();
const world = new HighlightChainWorld();

/** What every fake chat answer is decided by: job, model and the stage's workflow. */
const behaviours: Array<(dial: Dial) => Behaviour | null> = [];
const dials: Dial[] = [];
const replacementRows: Array<HighlightPickReplacementRecord & { jobId: string }> = [];
const recordedCalls = new Map<string, Record<string, unknown>>();
const reservations: string[] = [];

function behaviourOf(dial: Dial): Behaviour {
  for (const rule of behaviours) {
    const found = rule(dial);
    if (found !== null) return found;
  }
  return 'ok';
}

/** The text a model would write for this call, built from the prompt like the chain's fake. */
function replyFor(dial: Dial, userPrompt: string, images: number): string {
  if (dial.workflow === 'highlight_copy') {
    return JSON.stringify({
      title: `Final round ${dial.model}`,
      description: 'The turning point of the final.',
      tags: ['final', 'clutch'],
    });
  }
  const keys = [...userPrompt.matchAll(/CANDIDATE (c\d+):/gu)].map((match) => match[1] ?? '');
  return JSON.stringify({
    scores: keys.map((candidateId) => ({
      candidateId,
      hook: 6 + (Number(candidateId.slice(1)) % 4),
      payoff: 8,
      standalone: 8,
      categoryFit: 8,
      category: 'FUNNY',
      keep: true,
      why: `The play at ${candidateId} wins the round`,
      framesSupport: images > 0 ? true : null,
    })),
  });
}

/** chat-service's internal generate for a platform-paid pick, as the live client sees it. */
const chat = {
  generate: async (
    request: { jobId: string; model: string; stage: string; images: readonly unknown[] },
    chatRequestId: string,
    userPrompt: string,
  ) => {
    const dial: Dial = {
      jobId: request.jobId,
      model: request.model,
      workflow: `highlight_${request.stage.toLowerCase()}`,
      requestId: chatRequestId,
    };
    dials.push(dial);
    const behaviour = behaviourOf(dial);
    if (behaviour === 'down') {
      // An OpenRouter ":free" model rate-limited upstream, after chat's own four attempts.
      return highlightStatusOutcome(400, 'CLOUD_PROVIDER_UNAVAILABLE');
    }
    return {
      kind: 'OK' as const,
      answer: {
        content:
          behaviour === 'garbage'
            ? '{"scores": [{"candidateId": "c0'
            : replyFor(dial, userPrompt, request.images.length),
        inputTokens: 10,
        outputTokens: 5,
        clamped: false,
        platformPaid: true,
        costMicroUsd: null,
        settlement: null,
      },
    };
  },
};

const calls = {
  findByRequestId: async (requestId: string) => recordedCalls.get(requestId) ?? null,
  record: async (input: Record<string, unknown>) => {
    const id = String(input['requestId']);
    if (recordedCalls.has(id)) return false;
    recordedCalls.set(id, { ...input, pendingSettlement: null });
    return true;
  },
  jobPlanSlug: async () => 'free',
  countForModel: async (jobId: string, provider: string, model: string) =>
    [...recordedCalls.values()].filter(
      (row) => row['jobId'] === jobId && row['provider'] === provider && row['model'] === model,
    ).length,
  markSettled: async () => {},
};

const budget = {
  reserve: async (reservation: { row: { idempotencyKey: string } }) => {
    reservations.push(reservation.row.idempotencyKey);
    return 'RESERVED';
  },
  settle: async () => {},
  discard: async () => {},
  absorbedTodayMicroUsd: async () => 0n,
  countUnusable: async () => 0,
  bucketOf: () => 'FREE',
};

const pricing = { rateFor: async () => RATE, maxCallMicroUsd: highlightCallMaxMicroUsd };
const admission = {
  admit: async (_user: string, picks: Array<{ provider: string; model: string }>) =>
    picks.map((pick) => ({ ...pick, supportsVision: false, refusal: null })),
};
const catalog = {
  fallbackCatalog: async () => ({
    models: ['rep-a', 'rep-b', 'rep-c'].map((model, index) => ({
      provider: 'prov2',
      model,
      supportsVision: false,
      inputMicroUsd: index + 1,
      outputMicroUsd: index + 1,
    })),
    downProviders: new Set<string>(),
  }),
};

/** The table `highlight_pick_replacements`: unique per (job, position, sequence) and (job, model). */
const replacements = {
  jobFacts: async (jobId: string) => {
    const job = database.rows('highlightJob').find((row) => row['id'] === jobId);
    if (job === undefined) return null;
    return {
      jobId,
      userId: String(job['userId']),
      planSlug: String(job['planSlug']),
      policyVersion: Number(job['policyVersion']),
      picks: database
        .rows('highlightJobModel')
        .filter((row) => row['jobId'] === jobId)
        .map((row) => ({
          position: Number(row['position']),
          provider: String(row['provider']),
          model: String(row['model']),
          supportsVision: row['supportsVision'] === true,
        })),
    };
  },
  listForJob: async (jobId: string) =>
    replacementRows.filter((row) => row.jobId === jobId).map(({ jobId: _job, ...row }) => row),
  create: async (input: HighlightPickReplacementRecord & { jobId: string }) => {
    const clash = replacementRows.some(
      (row) =>
        row.jobId === input.jobId &&
        ((row.position === input.position && row.sequence === input.sequence) ||
          (row.provider === input.provider && row.model === input.model)),
    );
    if (clash) return false;
    replacementRows.push({ ...input });
    return true;
  },
};

/**
 * The user's daily tokens (ADR-257). Most jobs here use a permissive fake. 'job-t' runs the REAL
 * meter over auth-service's quota windows as one fake counter, with the hold table in memory.
 */
const permissiveMeter = fakeTokenMeter();
const holdRows = new MemoryTokenHolds();
const authWindows = new FakeAuthWindows();
const realMeter = new HighlightTokenMeterManager(holdRows.asRepository(), authWindows.asClient());
const tokenMeter: HighlightTokenMeterPort = {
  reserve: (input) => (input.jobId === 'job-t' ? realMeter : permissiveMeter).reserve(input),
  settle: (hold, usage) =>
    (hold.id.startsWith('row') ? realMeter : permissiveMeter).settle(hold, usage),
  release: (hold) => (hold.id.startsWith('row') ? realMeter : permissiveMeter).release(hold),
  releaseForJob: (jobId) => realMeter.releaseForJob(jobId),
};

const absorbed = new HighlightAbsorbedCostManager(calls as never, budget as never);
const platformPicks = new HighlightPlatformPickManager(
  calls as never,
  chat as never,
  admission as never,
  budget as never,
  absorbed,
  pricing as never,
  tokenMeter,
);
const picked = new HighlightPickedCallManager(
  calls as never,
  chat as never,
  platformPicks,
  absorbed,
  {} as never,
  {} as never,
  pricing as never,
  passThroughPickLease,
);
const fallback = new HighlightPickFallbackManager(
  picked,
  calls as never,
  replacements as never,
  new HighlightPickCandidateManager(admission as never, catalog as never, pricing as never),
);
const gateway = new HighlightModelGatewayService({} as never, fallback, {} as never);

@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: prisma },
    {
      provide: LIVE_REDIS_CLIENT,
      useValue: { set: async () => null, eval: async () => 0, get: async () => null },
    },
    { provide: RabbitMQService, useValue: { publish: async () => {}, subscribe: async () => {} } },
    { provide: LivePolicyService, useValue: {} },
  ],
  exports: [PrismaService, LIVE_REDIS_CLIENT, RabbitMQService, LivePolicyService],
})
class InfrastructureStubModule {}

function useEnvironment(): void {
  vi.stubEnv('LIVE_ROLE', 'all');
  vi.stubEnv('LIVE_DATABASE_URL', 'postgresql://localhost:5432/claw_live');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
  vi.stubEnv('AUTH_SERVICE_URL', 'http://auth.test');
  vi.stubEnv('CHAT_SERVICE_URL', 'http://chat.test');
  vi.stubEnv('CONNECTOR_SERVICE_URL', 'http://connector.test');
  vi.stubEnv('FILE_SERVICE_URL', 'http://file.test');
  vi.stubEnv('FILE_GENERATION_SERVICE_URL', 'http://file-generation.test');
  vi.stubEnv('RESEARCH_SERVICE_URL', 'http://research.test');
  vi.stubEnv('ROUTING_SERVICE_URL', 'http://routing.test');
  vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 't'.repeat(32));
  vi.stubEnv('JWT_SECRET', 'j'.repeat(32));
  vi.stubEnv('ENCRYPTION_KEY', '');
  AppConfig.validate();
}

let root = '';
let app: TestingModule;

beforeAll(async () => {
  useEnvironment();
  root = await mkdtemp(join(tmpdir(), 'claw-highlight-fallback-'));
  let builder = Test.createTestingModule({
    imports: [
      EntitlementsModule.forRoot({
        authServiceUrl: 'http://auth.test',
        interServiceToken: 't'.repeat(32),
      }),
      InfrastructureStubModule,
      HighlightsModule,
    ],
  });
  const replaced: [unknown, unknown][] = [
    [HIGHLIGHT_MEDIA_ROOT, root],
    [HIGHLIGHT_CLIP_STORE_ROOT, root],
    [HIGHLIGHT_VOLUME_ROOT, root],
    [HIGHLIGHT_HEARTBEAT_FILE_PATH, join(root, '.heartbeat')],
    [
      HIGHLIGHT_ENGINE_TIMINGS,
      {
        leaseMs: 60_000,
        heartbeatMs: 50,
        reconcileMs: 50,
        abortGraceMs: 300,
        shutdownGraceMs: 500,
      },
    ],
    [HighlightSourceProbeService, world.probe],
    [HighlightMediaToolService, world.media],
    [HighlightFfmpegManager, world.ffmpeg],
    [HighlightTranscriptionClient, world.transcription],
    [HighlightResearchClient, world.search],
    // The platform calls (research, sheets) stay the chain's fakes; the picked calls are real.
    [
      HIGHLIGHT_MODEL_GATEWAY_PORT,
      {
        invokePlatform: world.gateway.invokePlatform,
        invokePicked: (request: never) => gateway.invokePicked(request),
        admitPicks: async () => [],
      },
    ],
    [HIGHLIGHT_CHARGE_PORT, world.charge],
    // The fake download is not a video; the scan of a download is proven in highlight-link-scan-acquire.spec.ts.
    [HIGHLIGHT_SOURCE_SCAN_PORT, hashingScanner()],
    [HIGHLIGHT_EVENT_PORT, world.events],
    [HighlightEventBusService, world.events],
    [
      HIGHLIGHT_POLICY_PORT,
      {
        active: async () => ({ version: 1, config: POLICY }),
        byVersion: async () => ({ version: 1, config: POLICY }),
        planPolicy: () => PLAN,
        invalidate: () => {},
      },
    ],
    [HighlightFinishedPublisherService, {}],
    [HighlightRowSweeperService, {}],
    [HighlightWorkSweeperService, {}],
    [HighlightSpendRecoveryService, {}],
    [HighlightUploaderService, {}],
  ];
  for (const [token, value] of replaced) {
    builder = builder.overrideProvider(token as never).useValue(value);
  }
  app = await builder.compile();
  await app.init();
});

afterAll(async () => {
  await app?.close();
  await rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function seedJob(id: string, models: string[]): Promise<void> {
  await prisma['highlightJob']?.['create']?.({
    data: {
      id,
      userId: 'user-1',
      planSlug: 'free',
      idempotencyKey: id,
      requestHash: 'hash',
      sourceUrl: 'https://video.example.test/watch/1',
      sourceIdentity: 'example:1',
      platform: 'YOUTUBE',
      sourceKind: 'LINK',
      sourceUploadId: null,
      watchUrl: 'https://video.example.test/watch/1',
      title: 'Grand final',
      durationMs: CHAIN_DURATION_MS,
      outputLanguage: 'en',
      aspect: 'PORTRAIT',
      clipCount: 2,
      clipMinMs: 20_000,
      clipMaxMs: 60_000,
      categories: ['FUNNY'],
      policyVersion: 1,
      estimateLowMicroUsd: 1n,
      estimateHighMicroUsd: 2n,
      approvedMaxMicroUsd: 0n,
      queuedAt: new Date(),
      models: {
        create: models.map((model, position) => ({
          position,
          provider: 'prov',
          model,
          supportsVision: false,
        })),
      },
    },
  });
}

async function finish(id: string): Promise<{ status: string; failureCode: string | null }> {
  const job = (): { status: string; failureCode: string | null } =>
    database.rows('highlightJob').find((row) => row['id'] === id) as never;
  const ended = ['COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'PAUSED_CREDITS'];
  await vi.waitFor(() => expect(ended).toContain(job().status), {
    timeout: CHAIN_SETTLE_MS,
    interval: 50,
  });
  const { status, failureCode } = job();
  return { status, failureCode };
}

const stageStatus = (jobId: string, stage: HighlightStage): unknown =>
  database
    .rows('highlightStageRun')
    .find((row) => row['jobId'] === jobId && row['stage'] === stage)?.['status'];

const votesOf = (jobId: string): Array<Record<string, unknown>> => {
  const candidates = new Set(
    database
      .rows('highlightCandidate')
      .filter((row) => row['jobId'] === jobId)
      .map((row) => row['id']),
  );
  return database.rows('highlightVote').filter((row) => candidates.has(row['candidateId']));
};

// Not a speed limit: the whole pipeline runs for real here, and a busy machine is several times slower.
const CHAIN_SETTLE_MS = 180_000;
const CHAIN_TEST_MS = 200_000;

describe('a job whose judges fail is finished by replacement models', () => {
  it(
    'replaces a rate-limited pick, an unreadable pick and a copy writer, and says who answered',
    async () => {
      // a0 judges but cannot write copy; a1 is rate-limited upstream; a2 answers nothing readable.
      behaviours.push((dial) => {
        if (dial.jobId !== 'job-a') return null;
        if (dial.model === 'a0') return dial.workflow === 'highlight_copy' ? 'down' : 'ok';
        if (dial.model === 'a1') return 'down';
        return dial.model === 'a2' ? 'garbage' : null;
      });
      await seedJob('job-a', ['a0', 'a1', 'a2']);

      const outcome = await finish('job-a');

      expect(outcome).toEqual({ status: 'COMPLETED', failureCode: null });
      // Every pick got a replacement, and no replacement is a model of another pick of the job.
      const rows = replacementRows
        .filter((row) => row.jobId === 'job-a')
        .sort((first, second) => first.position - second.position);
      expect(rows.map((row) => [row.position, row.sequence, row.replacedModel])).toEqual([
        [0, 1, 'a0'],
        [1, 1, 'a1'],
        [2, 1, 'a2'],
      ]);
      expect(new Set(rows.map((row) => row.model)).size).toBe(3);
      expect(rows.map((row) => row.reasonCode).sort()).toEqual([
        'CLOUD_PROVIDER_UNAVAILABLE',
        'CLOUD_PROVIDER_UNAVAILABLE',
        'HIGHLIGHT_MODEL_REPLY_INVALID',
      ]);
      // The failed models were each asked once per judge batch (a2 twice: its reply and the repair), then
      // never again. The shortlist of 2 clips is 10 candidates, so two batches of eight.
      const asked = (model: string): number =>
        dials.filter((dial) => dial.jobId === 'job-a' && dial.model === model).length;
      const batches = Math.ceil(
        database.rows('highlightCandidate').filter((row) => row['jobId'] === 'job-a').length / 8,
      );
      expect(batches).toBe(2);
      expect(asked('a1')).toBe(batches);
      expect(asked('a2')).toBe(2 * batches);
      // The judges that answered are on the votes: pick 0 judged itself, 1 and 2 were replaced.
      const votes = votesOf('job-a');
      const answeredBy = (position: number): unknown[] =>
        votes
          .filter((vote) => vote['modelPosition'] === position)
          .map((vote) => (vote['details'] as { answeredBy?: { model: string } }).answeredBy?.model);
      expect(answeredBy(0).every((model) => model === undefined)).toBe(true);
      expect(answeredBy(1).every((model) => model === rows[1]?.model)).toBe(true);
      expect(answeredBy(2).every((model) => model === rows[2]?.model)).toBe(true);
      expect(votes.filter((vote) => vote['modelPosition'] === 1).length).toBeGreaterThan(0);
      // The clip text was written by the lead's replacement.
      for (const clip of database.rows('highlightClip').filter((row) => row['jobId'] === 'job-a')) {
        expect(clip['title']).toBe(`Final round ${rows[0]?.model}`);
      }
      // A fallback was used, so the stages say so.
      expect(stageStatus('job-a', HighlightStage.JUDGE)).toBe('DEGRADED');
      expect(stageStatus('job-a', HighlightStage.COPY)).toBe('DEGRADED');
      // Free: every dial was counted in the platform's own ledger under its own attempt id.
      expect(reservations.some((key) => key.includes(':f1#'))).toBe(true);
    },
    CHAIN_TEST_MS,
  );

  it('a repeated request id of a replaced pick is answered from its record, dialling nothing', async () => {
    const before = dials.length;
    const recorded = [...recordedCalls.values()].find(
      (row) => row['jobId'] === 'job-a' && String(row['requestId']).endsWith(':f1'),
    );
    expect(recorded).toBeDefined();
    const original = String(recorded?.['requestId']).slice(0, -3);
    const position = Number(original.split(':').at(-1));

    const again = await gateway.invokePicked({
      requestId: original,
      jobId: 'job-a',
      userId: 'user-1',
      stage: recorded?.['stage'] as HighlightStage,
      position,
      provider: 'prov',
      model: `a${String(position)}`,
      prompt: { system: 'judge', user: 'again' },
      images: [],
      schema: { safeParse: (value: unknown) => ({ success: true, data: value }) } as never,
      maxOutputTokens: 100,
      signal: new AbortController().signal,
    });

    expect(again).toMatchObject({ kind: 'OK', replayed: true });
    expect(dials).toHaveLength(before);
  });

  it(
    'a pick no model can stand in for is dropped, and the job finishes with the judges left',
    async () => {
      behaviours.push((dial) => {
        if (dial.jobId !== 'job-c') return null;
        // c1 and every model that could replace it are rate-limited; c0 and c2 are fine.
        return dial.model === 'c1' || dial.model.startsWith('rep-') ? 'down' : null;
      });
      await seedJob('job-c', ['c0', 'c1', 'c2']);

      const outcome = await finish('job-c');

      // Two of three picks judged, which is the policy's minimum (minJudgeModels: 2).
      expect(outcome).toEqual({ status: 'COMPLETED', failureCode: null });
      expect(
        replacementRows
          .filter((row) => row.jobId === 'job-c')
          .map((row) => row.sequence)
          .sort(),
      ).toEqual([1, 2]);
      expect(votesOf('job-c').every((vote) => vote['modelPosition'] !== 1)).toBe(true);
      expect(stageStatus('job-c', HighlightStage.JUDGE)).toBe('DEGRADED');
    },
    CHAIN_TEST_MS,
  );

  it(
    'fails with the quorum code, quickly and with the precise unit code, when too few judges are left',
    async () => {
      behaviours.push((dial) => {
        if (dial.jobId !== 'job-d') return null;
        return dial.model === 'd0' ? 'ok' : 'down';
      });
      const started = Date.now();
      await seedJob('job-d', ['d0', 'd1', 'd2']);

      const outcome = await finish('job-d');

      expect(outcome).toEqual({ status: 'FAILED', failureCode: 'HIGHLIGHT_MODEL_QUORUM' });
      // No 26-minute wait for an outage that no other model can wait out for us.
      // The limit only has to stay far below that wait.
      expect(Date.now() - started).toBeLessThan(CHAIN_SETTLE_MS);
      const failedUnits = database
        .rows('highlightWorkUnit')
        .filter((unit) => unit['jobId'] === 'job-d' && unit['status'] === 'FAILED');
      expect(failedUnits.length).toBeGreaterThan(0);
      // Each failed unit says precisely why: the pick's provider failed and no model could stand in.
      expect(new Set(failedUnits.map((unit) => unit['errorCode']))).toEqual(
        new Set(['HIGHLIGHT_MODEL_UNAVAILABLE']),
      );
      expect(stageStatus('job-d', HighlightStage.JUDGE)).toBe('FAILED');
    },
    CHAIN_TEST_MS,
  );
});

// ADR-257: the day runs out in the middle of a Free job. The job pauses on TOKENS and keeps what it
// finished; the next day the user resumes and only the missing calls are made. The real token meter
// runs over auth's quota windows (fake), so what is counted is what the calls reported.
describe('a job whose daily tokens run out pauses and continues', () => {
  const jobRow = (id: string): Record<string, unknown> | undefined =>
    database.rows('highlightJob').find((row) => row['id'] === id);
  const dialsOf = (jobId: string): string[] =>
    dials.filter((dial) => dial.jobId === jobId).map((dial) => dial.requestId);

  it(
    'pauses on TOKENS without losing or repeating any call, then finishes on resume',
    async () => {
      holdRows.generations.set('job-t', 1);
      // The user spends the rest of the day in chat after the judge calls (three picks, two batches of
      // the 10 candidates of 2 clips): the copy stage finds the window full.
      const judgeCalls = 3 * 2;
      const reserve = realMeter.reserve.bind(realMeter);
      let taken = 0;
      realMeter.reserve = async (input) => {
        taken += 1;
        if (taken === judgeCalls + 1) authWindows.used = authWindows.limit;
        return reserve(input);
      };
      await seedJob('job-t', ['t0', 't1', 't2']);

      const paused = await finish('job-t');

      expect(paused.status).toBe('PAUSED_CREDITS');
      expect(jobRow('job-t')?.['pauseReason']).toBe('TOKENS');
      expect(dialsOf('job-t')).toHaveLength(judgeCalls);
      // The wallet was never touched, and nothing is left held for the user's window.
      expect(jobRow('job-t')?.['chargedMicroUsd']).toBe(0n);
      expect(authWindows.ledger).toHaveLength(judgeCalls);
      expect([...holdRows.rows.values()].filter((row) => row.state === 'OPEN')).toHaveLength(0);
      const recordedBefore = [...recordedCalls.keys()].filter((id) => id.includes('job-t'));

      // The next day: the window is empty again. The user resumes, and the job goes on.
      authWindows.used = 0;
      realMeter.reserve = reserve;
      const resumed = await app
        .get(HighlightJobRepository)
        .resume({ userId: 'user-1', jobId: 'job-t', approvedMaxMicroUsd: 0n, hasStarted: true });
      expect(resumed).toBe(true);

      const outcome = await finish('job-t');

      expect(['COMPLETED', 'COMPLETED_PARTIAL']).toContain(outcome.status);
      // Calls answered before the pause came back from their records: no request id was dialled twice.
      const everyDial = dialsOf('job-t');
      expect(new Set(everyDial).size).toBe(everyDial.length);
      for (const id of recordedBefore) expect(recordedCalls.has(id)).toBe(true);
      // Every dialled call was counted once at what it reported (10 in, 5 out), and nothing else:
      // what the window holds now is exactly the day's calls.
      expect(authWindows.ledger.every((entry) => entry.input === 10 && entry.output === 5)).toBe(
        true,
      );
      expect(authWindows.used).toBe((authWindows.ledger.length - judgeCalls) * 15);
      expect([...holdRows.rows.values()].filter((row) => row.state === 'OPEN')).toHaveLength(0);
    },
    CHAIN_TEST_MS,
  );
});
