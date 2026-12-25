// The whole stage chain: the real HighlightsModule with its real handlers, only the outside edges
// faked. Every stage has exactly one handler, the engine reports ready, and one queued job runs
// through all eleven stages to COMPLETED. The database is an in-memory double and ffmpeg, yt-dlp and
// the models are fakes: this proves the wiring between the packages, not Postgres or real media.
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
} from '@claw/shared-types';
import { Global, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';

import { AppConfig } from '../../../../app/config/app.config';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { LivePolicyService } from '../../../policy/services/live-policy.service';
import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { HighlightTranscriptionClient } from '../../analysis/clients/highlight-transcription.client';
import { highlightShortlistSize } from '../../contracts/utilities/highlight-shortlist.utility';
import { HIGHLIGHT_STAGE_ORDER } from '../../contracts/constants/highlight-stage.constants';
import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_ENGINE_HEALTH_PORT,
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_MODEL_GATEWAY_PORT,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_SOURCE_SCAN_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightEngineState } from '../../contracts/enums/highlight-engine-state.enum';
import type { HighlightEngineHealthPort } from '../../contracts/ports/highlight-engine-health.port';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import { highlightCandidateDetailsSchema } from '../../contracts/schemas/highlight-candidate.schema';
import { HIGHLIGHT_CLIP_STORE_ROOT } from '../../delivery/constants/highlight-delivery.constants';
import {
  HIGHLIGHT_ENGINE_TIMINGS,
  HIGHLIGHT_HEARTBEAT_FILE_PATH,
} from '../../engine/constants/highlight-engine-runtime.constants';
import { HighlightStageRegistryService } from '../../engine/services/highlight-stage-registry.service';
import { HighlightsModule } from '../../highlights.module';
import { hashingScanner } from '../../media/__tests__/support/hashing-scanner';
import { highlightStoredExplanationSchema } from '../../contracts/schemas/highlight-clip-explanation.schema';
import { HighlightFinishedPublisherService } from '../../jobs/services/highlight-finished-publisher.service';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { HighlightMediaToolService } from '../../media/services/highlight-media-tool.service';
import { HighlightSourceProbeService } from '../../media/services/highlight-source-probe.service';
import { HighlightFfmpegManager } from '../../render/managers/highlight-ffmpeg.manager';
import { HighlightResearchClient } from '../../research/clients/highlight-research.client';
import { HighlightEventBusService } from '../../realtime/services/highlight-event-bus.service';
import { HighlightRowSweeperService } from '../../retention/services/highlight-row-sweeper.service';
import { HighlightWorkSweeperService } from '../../retention/services/highlight-work-sweeper.service';
import { HIGHLIGHT_VOLUME_ROOT } from '../../retention/constants/highlight-retention.constants';
import { HighlightSpendRecoveryService } from '../../billing/services/highlight-spend-recovery.service';
import { HighlightUploaderService } from '../../youtube/services/highlight-uploader.service';
import { CHAIN_DURATION_MS, HighlightChainWorld } from './support/highlight-chain-fakes';
import { HighlightChainPrisma } from './support/highlight-chain-prisma';

const PLAN: HighlightPlanPolicy = {
  enabled: true,
  jobsPerMonth: null,
  jobsPerDay: 3,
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
  plans: { pro: PLAN },
  defaultPlan: { ...PLAN, enabled: false },
  platformModelChains: { vision: [], text: [] },
} as unknown as HighlightPolicyConfig;

const database = new HighlightChainPrisma();
const prisma = database.client();
const world = new HighlightChainWorld();

@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: prisma },
    {
      provide: LIVE_REDIS_CLIENT,
      useValue: { set: async () => null, eval: async () => 0, get: async () => null },
    },
    { provide: RabbitMQService, useValue: { publish: async () => {}, subscribe: async () => {} } },
    // Live Intelligence's own policy: the sources module media imports needs it to boot.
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

const registrations: { stage: HighlightStage; handler: string }[] = [];
let root = '';
let app: TestingModule;

beforeAll(async () => {
  useEnvironment();
  root = await mkdtemp(join(tmpdir(), 'claw-highlight-chain-'));
  const register = HighlightStageRegistryService.prototype.register;
  vi.spyOn(HighlightStageRegistryService.prototype, 'register').mockImplementation(function (
    this: HighlightStageRegistryService,
    handler,
  ) {
    registrations.push({ stage: handler.stage, handler: handler.constructor.name });
    register.call(this, handler);
  });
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
  const replacements: [unknown, unknown][] = [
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
    [HIGHLIGHT_MODEL_GATEWAY_PORT, world.gateway],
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
    // Loops of other packages that are not part of the stage chain.
    [HighlightFinishedPublisherService, {}],
    [HighlightRowSweeperService, {}],
    [HighlightWorkSweeperService, {}],
    [HighlightSpendRecoveryService, {}],
    [HighlightUploaderService, {}],
  ];
  for (const [token, value] of replacements) {
    builder = builder.overrideProvider(token as never).useValue(value);
  }
  app = await builder.compile();
});

afterAll(async () => {
  await app?.close();
  await rm(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function seedJob(seeing = 2, key = 'chain-1'): Promise<string> {
  const job = (await prisma['highlightJob']?.['create']?.({
    data: {
      userId: 'user-1',
      planSlug: 'pro',
      idempotencyKey: key,
      requestHash: 'hash',
      sourceUrl: 'https://video.example.test/watch/1',
      sourceIdentity: 'example:1',
      platform: 'YOUTUBE',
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
      approvedMaxMicroUsd: 50_000_000n,
      queuedAt: new Date(),
      models: {
        create: [0, 1, 2].map((position) => ({
          position,
          provider: 'prov',
          model: `m${String(position)}`,
          supportsVision: position < seeing,
        })),
      },
    },
  })) as { id: string };
  return job.id;
}

// Not a speed limit: the whole pipeline runs for real here, and a busy machine is several times slower.
const CHAIN_SETTLE_MS = 180_000;
const CHAIN_TEST_MS = 200_000;

describe('the Highlight stage chain', () => {
  it('has exactly one handler for every stage, and the engine is ready', async () => {
    await app.init();
    const registry = app.get<HighlightStageRegistryPort>(HIGHLIGHT_STAGE_REGISTRY);
    const health = app.get<HighlightEngineHealthPort>(HIGHLIGHT_ENGINE_HEALTH_PORT);

    expect(registry.missingStages()).toEqual([]);
    for (const stage of HIGHLIGHT_STAGE_ORDER) {
      expect(registrations.filter((item) => item.stage === stage)).toHaveLength(1);
    }
    expect(registrations).toHaveLength(HIGHLIGHT_STAGE_ORDER.length);
    expect(Object.values(HighlightStage)).toHaveLength(HIGHLIGHT_STAGE_ORDER.length);
    expect(
      Object.fromEntries(registrations.map((item) => [item.stage, item.handler])),
    ).toMatchObject({
      CANDIDATES: 'HighlightCandidatesStageService',
      JUDGE: 'HighlightJudgeStageService',
      COPY: 'HighlightCopyStageService',
    });
    expect(health.health()).toEqual({ state: HighlightEngineState.READY, missingStages: [] });
  });

  it(
    'runs one queued job through all eleven stages to COMPLETED',
    async () => {
      const jobId = await seedJob();
      const job = (): { status: string; failureCode: string | null; progressPercent: number } =>
        database.rows('highlightJob').find((row) => row['id'] === jobId) as never;
      const ended = ['COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'PAUSED_CREDITS'];
      await vi.waitFor(() => expect(ended).toContain(job().status), {
        timeout: CHAIN_SETTLE_MS,
        interval: 50,
      });

      const stages = database
        .rows('highlightStageRun')
        .map((run) => [run['stage'], run['status'], run['errorCode']]);
      expect({ status: job().status, failureCode: job().failureCode, stages }).toMatchObject({
        status: 'COMPLETED',
        failureCode: null,
      });
      expect(job().progressPercent).toBe(100);
      expect(stages.map(([stage]) => stage).sort()).toEqual([...HIGHLIGHT_STAGE_ORDER].sort());
      expect(stages.filter(([, status]) => status === 'FAILED')).toEqual([]);

      const clips = database.rows('highlightClip');
      expect(clips).toHaveLength(2);
      for (const clip of clips) {
        expect(clip['status']).toBe('READY');
        expect(clip['title']).toMatch(/^Final round/u);
        expect(clip['tags']).toBe('final,clutch');
        expect(clip['copyVersion']).toBe(2);
        expect(clip['editedByUser']).toBe(false);
        const explanation = highlightStoredExplanationSchema.parse(clip['explanation']);
        expect(explanation).toMatchObject({ jurorCount: 3, proposedBy: 3, verification: 'PASS' });
      }
      expect(database.rows('highlightRendition').map((item) => item['status'])).toEqual([
        'READY',
        'READY',
      ]);
      for (const candidate of database.rows('highlightCandidate')) {
        expect(highlightCandidateDetailsSchema.safeParse(candidate['details']).success).toBe(true);
      }

      // The picked calls stay inside what the estimate priced: one per pick and batch, one per clip.
      const batches = Math.ceil(database.rows('highlightCandidate').length / 8);
      const judged = world.picked.filter((call) => call.stage === HighlightStage.JUDGE);
      expect(database.rows('highlightCandidate').length).toBeLessThanOrEqual(
        highlightShortlistSize(2),
      );
      expect(judged).toHaveLength(3 * batches);
      expect(world.picked.filter((call) => call.stage === HighlightStage.COPY)).toHaveLength(2);
      expect(new Set(world.picked.map((call) => call.requestId)).size).toBe(world.picked.length);

      // The close look: every shortlisted candidate got its own sheet from the source, and each seeing judge
      // was sent it beside the sweep sheet, for every candidate of its batch. The text judge saw nothing.
      const candidates = database.rows('highlightCandidate').length;
      expect(world.looks).toHaveLength(candidates);
      for (const look of world.looks) {
        expect(look.outputDirectory).toMatch(/[/\\]look-c\d+$/u);
        expect(look.columns * look.rows).toBe(8);
        expect(Number.isInteger(look.generation)).toBe(true);
      }
      for (const call of judged) {
        const position = Reflect.get(call, 'position') as number;
        const keys = [...call.prompt.user.matchAll(/CANDIDATE (c\d+):/gu)].length;
        expect(call.images.length).toBe(position < 2 ? 2 * keys : 0);
        expect(call.prompt.user.includes('a close look')).toBe(position < 2);
      }
    },
    CHAIN_TEST_MS,
  );

  // Owner decision 2026-12-01: any picks may start a job, so the engine must finish with fewer
  // seeing judges than the frame check needs. It then says the frames were not checked.
  it.each([0, 1])(
    'runs a job with %i seeing judges to COMPLETED and marks the frames unchecked',
    async (seeing) => {
      const before = world.picked.length;
      const jobId = await seedJob(seeing, `chain-seeing-${String(seeing)}`);
      const status = (): string =>
        String(database.rows('highlightJob').find((row) => row['id'] === jobId)?.['status']);
      const ended = ['COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'PAUSED_CREDITS'];
      await vi.waitFor(() => expect(ended).toContain(status()), {
        timeout: CHAIN_SETTLE_MS,
        interval: 50,
      });

      expect(status()).toBe('COMPLETED');
      const clips = database.rows('highlightClip').filter((clip) => clip['jobId'] === jobId);
      expect(clips).toHaveLength(2);
      for (const clip of clips) {
        expect(highlightStoredExplanationSchema.parse(clip['explanation'])).toMatchObject({
          jurorCount: 3,
          verification: 'UNAVAILABLE',
        });
      }
      const judged = world.picked
        .slice(before)
        .filter((call) => call.stage === HighlightStage.JUDGE);
      // A picked call carries its pick's position; `images` is only set when the pick sees.
      const withImages = new Set(
        judged
          .filter((call) => (call.images?.length ?? 0) > 0)
          .map((call) => Reflect.get(call, 'position') as number),
      );
      expect(judged.length).toBeGreaterThanOrEqual(3);
      expect(withImages.size).toBe(seeing);
    },
    CHAIN_TEST_MS,
  );
});
