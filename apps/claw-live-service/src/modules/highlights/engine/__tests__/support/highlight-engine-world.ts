// A whole engine wired by hand around fake stage handlers. By default it runs on the in-memory
// Prisma double; with HIGHLIGHT_TEST_DATABASE_URL (a throwaway database with the live-service
// migrations applied, never the app's own) the same specs run on real Postgres.
import { randomUUID } from 'node:crypto';
import {
  type HighlightPlanPolicy,
  type HighlightPolicyConfig,
  HighlightStage,
} from '@claw/shared-types';
import { type Mock, vi } from 'vitest';

import {
  type HighlightJob,
  type HighlightStageRun,
  type HighlightWorkUnit,
} from '../../../../../generated/prisma';
import { createPrismaDatabase } from '../../../../../generated/prisma/client';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_STAGE_ORDER } from '../../../contracts/constants/highlight-stage.constants';
import { HighlightUnitOutcomeKind } from '../../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightEventDraft } from '../../../contracts/types/highlight-event.types';
import type { HighlightJobLease } from '../../../contracts/types/highlight-job.types';
import type { ActiveHighlightPolicy } from '../../../contracts/types/highlight-policy.types';
import type {
  HighlightStageHandler,
  UnitDoneOutcome,
} from '../../../contracts/types/highlight-stage.types';
import { HighlightJobLifecycleManager } from '../../managers/highlight-job-lifecycle.manager';
import { HighlightJobRunnerManager } from '../../managers/highlight-job-runner.manager';
import { HighlightStageManager } from '../../managers/highlight-stage.manager';
import { HighlightUnitManager } from '../../managers/highlight-unit.manager';
import { HighlightWaveManager } from '../../managers/highlight-wave.manager';
import { HighlightJobStateRepository } from '../../repositories/highlight-job-state.repository';
import { HighlightLeaseRepository } from '../../repositories/highlight-lease.repository';
import { HighlightEngineHealthService } from '../../services/highlight-engine-health.service';
import { HighlightEngineNotifierService } from '../../services/highlight-engine-notifier.service';
import { HighlightEnginePortsService } from '../../services/highlight-engine-ports.service';
import { HighlightEngineReconcilerService } from '../../services/highlight-engine-reconciler.service';
import { HighlightFencedWriterService } from '../../services/highlight-fenced-writer.service';
import { HighlightHeartbeatFileService } from '../../services/highlight-heartbeat-file.service';
import { HighlightLeaseBoardService } from '../../services/highlight-lease-board.service';
import { HighlightStageRegistryService } from '../../services/highlight-stage-registry.service';
import type { HighlightEngineTimings } from '../../types/highlight-engine.types';
import { FakeHighlightPrisma } from './highlight-fake-prisma';

export const REAL_DATABASE_URL = process.env['HIGHLIGHT_TEST_DATABASE_URL'];

export const FAST_TIMINGS: HighlightEngineTimings = {
  leaseMs: 60_000,
  heartbeatMs: 25,
  reconcileMs: 25,
  abortGraceMs: 300,
  shutdownGraceMs: 500,
};

const PLAN: HighlightPlanPolicy = {
  enabled: true,
  jobsPerMonth: null,
  jobsPerDay: 3,
  concurrentJobs: 1,
  maxSourceSeconds: 7200,
  maxClips: 20,
  maxOutputHeight: 1080,
  priceMicroUsdPerSourceMinute: 12_000,
  priceMicroUsdPerRendition: 30_000,
  maxStoredBytes: 10_000_000_000,
};

export function policyConfig(): HighlightPolicyConfig {
  return {
    featureEnabled: true,
    killSwitch: false,
    workerSlots: 1,
    sourceRetentionHours: 24,
    clipRetentionDays: 7,
    jobMaxRunHours: 24,
    plans: { pro: PLAN },
    defaultPlan: { ...PLAN, enabled: false },
  } as unknown as HighlightPolicyConfig;
}

export type HandlerOverrides = Partial<Omit<HighlightStageHandler, 'stage'>>;

/** A stage with one unit that succeeds at once; FINALIZE only returns. */
export function fakeHandler(
  stage: HighlightStage,
  overrides: HandlerOverrides = {},
): HighlightStageHandler {
  return {
    stage,
    optional: false,
    concurrency: () => 1,
    isApplicable: () => true,
    plan: async () => [{ unitKey: 'main', phase: 0 }],
    runUnit: async () => done(),
    persist: async () => {},
    ...overrides,
  };
}

export function done(result: string = 'ok', degraded = false): UnitDoneOutcome {
  return { kind: HighlightUnitOutcomeKind.DONE as const, result, degraded };
}

export async function waitFor(
  check: () => boolean | Promise<boolean>,
  what: string,
  timeoutMs = 8000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

export type WorldOptions = {
  handlers?: Partial<Record<HighlightStage, HandlerOverrides>>;
  timings?: Partial<HighlightEngineTimings>;
  heartbeatPath?: string;
};

export function createPrisma(): PrismaService {
  return REAL_DATABASE_URL === undefined
    ? (new FakeHighlightPrisma().client() as PrismaService)
    : (createPrismaDatabase(REAL_DATABASE_URL) as unknown as PrismaService);
}

/** Closes the throwaway database's pool; the in-memory double holds nothing. */
export async function closePrisma(prisma: PrismaService): Promise<void> {
  if (REAL_DATABASE_URL === undefined) return;
  await (prisma as unknown as { close: () => Promise<void> }).close();
}

/** An empty store for one spec: a new in-memory double, or the emptied throwaway database. */
export async function freshPrisma(current: PrismaService): Promise<PrismaService> {
  if (REAL_DATABASE_URL === undefined) return createPrisma();
  await current.orm.public.HighlightJob.where((job) => job.id.isNotNull()).deleteAndCount();
  await current.orm.public.HighlightTombstone.where((row) =>
    row.jobId.isNotNull(),
  ).deleteAndCount();
  return current;
}

export type FakePolicy = {
  active: Mock<() => Promise<ActiveHighlightPolicy>>;
  byVersion: Mock<(version: number) => Promise<ActiveHighlightPolicy>>;
  planPolicy: () => HighlightPlanPolicy;
  invalidate: () => void;
};

export type Engine = {
  prisma: PrismaService;
  timings: HighlightEngineTimings;
  published: { jobId: string; event: HighlightEventDraft }[];
  config: HighlightPolicyConfig;
  policy: FakePolicy;
  deletion: { purgeJob: Mock<(lease: HighlightJobLease) => Promise<void>> };
  registry: HighlightStageRegistryService;
  leases: HighlightLeaseRepository;
  state: HighlightJobStateRepository;
  writer: HighlightFencedWriterService;
  lifecycle: HighlightJobLifecycleManager;
  runner: HighlightJobRunnerManager;
  health: HighlightEngineHealthService;
  reconciler: HighlightEngineReconcilerService;
  /** One reconcile pass, then waits until every job it started has been let go. */
  pass: () => Promise<void>;
};

export function createEngine(prisma: PrismaService, options: WorldOptions = {}): Engine {
  const timings = { ...FAST_TIMINGS, ...options.timings };
  const published: { jobId: string; event: HighlightEventDraft }[] = [];
  const events = {
    publish: async (jobId: string, event: HighlightEventDraft) => {
      published.push({ jobId, event });
    },
    discard: async () => {},
  };
  const config = policyConfig();
  const policy: FakePolicy = {
    active: vi.fn(async () => ({ version: 2, config })),
    byVersion: vi.fn(async (version: number) => ({ version, config })),
    planPolicy: () => PLAN,
    invalidate: () => {},
  };
  const deletion = {
    purgeJob: vi.fn(async (lease: HighlightJobLease) => {
      await prisma.orm.public.HighlightJob.where({ id: lease.jobId }).deleteAndCount();
    }),
  };
  const db = prisma;
  const registry = new HighlightStageRegistryService();
  const overrides = new Map<string, HandlerOverrides>(Object.entries(options.handlers ?? {}));
  for (const stage of HIGHLIGHT_STAGE_ORDER) {
    registry.register(
      fakeHandler(stage, {
        ...(stage === HighlightStage.FINALIZE ? { persist: persistReadyClips() } : {}),
        ...overrides.get(stage),
      }),
    );
  }

  const leases = new HighlightLeaseRepository(db);
  const state = new HighlightJobStateRepository(db);
  const writer = new HighlightFencedWriterService(db, timings);
  const ports = new HighlightEnginePortsService(policy, deletion);
  const notifier = new HighlightEngineNotifierService(events);
  const lifecycle = new HighlightJobLifecycleManager(writer, state, leases, ports, notifier);
  const units = new HighlightUnitManager(writer, state, notifier);
  const waves = new HighlightWaveManager(state, units, timings);
  const stages = new HighlightStageManager(writer, state, waves, notifier);
  const runner = new HighlightJobRunnerManager(state, leases, ports, registry, lifecycle, stages);
  const health = new HighlightEngineHealthService(registry, ports);
  const heartbeatFile = new HighlightHeartbeatFileService(options.heartbeatPath ?? '', timings);
  const reconciler = new HighlightEngineReconcilerService(
    leases,
    runner,
    lifecycle,
    ports,
    health,
    heartbeatFile,
    timings,
    new HighlightLeaseBoardService(),
  );

  const pass = async (): Promise<void> => {
    await reconciler.tick();
    await waitFor(() => reconciler.activeJobs === 0, 'the runners to finish');
  };

  return {
    prisma,
    timings,
    published,
    config,
    policy,
    deletion,
    registry,
    leases,
    state,
    writer,
    lifecycle,
    runner,
    health,
    reconciler,
    pass,
  };
}

/** Marks as many clips READY as the job asked for, as the render stage would have. */
export function persistReadyClips(count?: number): HighlightStageHandler['persist'] {
  return async (tx, ctx) => {
    for (let rank = 1; rank <= (count ?? ctx.job.clipCount); rank += 1) {
      const candidate = await tx.orm.public.HighlightCandidate.create({
        jobId: ctx.job.id,
        candidateKey: `candidate-${String(rank)}`,
        startMs: 0,
        endMs: 20_000,
        category: 'FUNNY',
        reason: 'spec',
      });
      await tx.orm.public.HighlightClip.create({
        jobId: ctx.job.id,
        rank,
        candidateId: candidate.id,
        startMs: 0,
        endMs: 20_000,
        category: 'FUNNY',
        status: 'READY',
        language: 'en',
      });
    }
  };
}

export async function seedJob(
  prisma: PrismaService,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const row = await prisma.orm.public.HighlightJob.create({
    userId: 'user-1',
    planSlug: 'pro',
    idempotencyKey: randomUUID(),
    requestHash: 'hash',
    sourceUrl: 'https://video.example.test/watch/1',
    sourceIdentity: 'example:1',
    platform: 'YOUTUBE',
    watchUrl: 'https://video.example.test/watch/1',
    durationMs: 600_000,
    outputLanguage: 'en',
    aspect: 'PORTRAIT',
    clipCount: 2,
    clipMinMs: 20_000,
    clipMaxMs: 60_000,
    policyVersion: 1,
    estimateLowMicroUsd: 1n,
    estimateHighMicroUsd: 2n,
    approvedMaxMicroUsd: 5_000_000n,
    models: (models) =>
      models.create([
        { position: 0, provider: 'provider', model: 'model-a', supportsVision: true },
      ]),
    ...overrides,
  });
  return row.id;
}

export async function readJob(prisma: PrismaService, id: string): Promise<HighlightJob> {
  const row = await prisma.orm.public.HighlightJob.where({ id }).first();
  if (row === null) throw new Error('job not found');
  return row;
}

export async function readUnits(
  prisma: PrismaService,
  jobId: string,
  stage: HighlightStage,
): Promise<HighlightWorkUnit[]> {
  return prisma.orm.public.HighlightWorkUnit.where({ jobId, stage }).all();
}

export async function readStage(
  prisma: PrismaService,
  jobId: string,
  stage: HighlightStage,
): Promise<HighlightStageRun | null> {
  return prisma.orm.public.HighlightStageRun.where({ jobId, stage }).first();
}

/** Time travel: every retry backoff and resume time of the job is due now. */
export async function makeDue(prisma: PrismaService, jobId: string): Promise<void> {
  const past = new Date(Date.now() - 1000);
  await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({ resumeAt: past });
  await prisma.orm.public.HighlightWorkUnit.where({ jobId, status: 'PENDING' }).updateAndCount({
    nextAttemptAt: past,
  });
}

/** As if the holder died: its lease ran out without being given back. */
export async function expireLease(prisma: PrismaService, jobId: string): Promise<void> {
  await prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
    leaseExpiresAt: new Date(Date.now() - 1000),
  });
}
