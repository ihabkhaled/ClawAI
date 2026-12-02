import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

import { PrismaPg } from '@prisma/adapter-pg';
import {
  HighlightErrorCode,
  HighlightPauseReason,
  HighlightStage,
  HighlightRenditionAspect as WireRenditionAspect,
} from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { testWorkerToken } from '../../../../common/utilities/__tests__/highlight-worker-env.helper';
import { highlightWorkerDatabaseUrl } from '../../../../common/utilities/highlight-worker-db.utility';
import {
  HighlightAssetKind,
  HighlightCategory,
  HighlightClipStatus,
  PrismaClient,
  HighlightStage as StoredStage,
} from '../../../../generated/prisma';
import { HighlightNeighbourSide } from '../../analysis/enums/highlight-neighbour-side.enum';
import { HighlightAnalysisRepository } from '../../analysis/repositories/highlight-analysis.repository';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightCopyRepository } from '../../copy/repositories/highlight-copy.repository';
import {
  createEngine,
  type Engine,
  readJob,
  seedJob,
} from '../../engine/__tests__/support/highlight-engine-world';
import { HighlightFinalizeRepository } from '../../jobs/repositories/highlight-finalize.repository';
import { HighlightMediaRepository } from '../../media/repositories/highlight-media.repository';
import { HighlightPolicyRepository } from '../../policy/repositories/highlight-policy.repository';
import { HighlightRenderRepository } from '../../render/repositories/highlight-render.repository';
import { HighlightResearchRepository } from '../../research/repositories/highlight-research.repository';
import { HighlightPurgeRepository } from '../../retention/repositories/highlight-purge.repository';
import { HighlightSweepRepository } from '../../retention/repositories/highlight-sweep.repository';
import { HighlightSelectionRepository } from '../../selection/repositories/highlight-selection.repository';
import { HighlightWorkerRoleRepository } from '../repositories/highlight-worker-role.repository';
import { HighlightWorkerRoleService } from '../services/highlight-worker-role.service';

// The worker's database role on REAL Postgres: the API's own provisioning writes it, then every
// write the worker's repositories make runs AS that role, and everything it must not do is tried.
// Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY database that has the
// live-service migrations applied (never the app's own database).

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
const token = testWorkerToken();

const client = (connectionString: string): PrismaClient =>
  new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

let owner: PrismaClient;
let worker: PrismaClient;

function workerUrl(): string {
  const url = new URL(OWNER_URL);
  url.username = 'claw_highlight_worker';
  url.password = '';
  return highlightWorkerDatabaseUrl(url.toString(), token);
}

const sql = (statement: string): Promise<unknown> => worker.$executeRawUnsafe(statement);

async function engineRun(
  handlers: Parameters<typeof createEngine>[1],
  overrides: Record<string, unknown> = {},
): Promise<{ jobId: string; engine: Engine }> {
  const jobId = await seedJob(owner, overrides);
  const engine = createEngine(worker, handlers);
  await engine.pass();
  await engine.reconciler.onModuleDestroy();
  return { jobId, engine };
}

describe.skipIf(OWNER_URL === '')('the highlight worker database role on real Postgres', () => {
  beforeAll(async () => {
    owner = client(OWNER_URL);
    await owner.highlightPublication.deleteMany({});
    await owner.highlightJob.deleteMany({});
    await owner.highlightTombstone.deleteMany({});
    await owner.highlightPolicyVersion.deleteMany({});
    const require = createRequire(import.meta.url);
    const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
      DEFAULT_POLICY_CONFIG: object;
    };
    await owner.highlightPolicyVersion.create({
      data: { version: 1, activeKey: 'active', config: seeder.DEFAULT_POLICY_CONFIG },
    });
    const role = new HighlightWorkerRoleService(new HighlightWorkerRoleRepository(owner as never));
    // Twice: every API boot writes it again over the existing role.
    await expect(role.provision(token, 10)).resolves.toBe(true);
    await expect(role.provision(token, 10)).resolves.toBe(true);
    worker = client(workerUrl());
  }, 60_000);

  afterAll(async () => {
    await worker?.$disconnect();
    await owner?.$disconnect();
  });

  it('logs in with the derived password as a role with no power of its own', async () => {
    await expect(worker.$queryRaw`SELECT current_user::text AS name`).resolves.toEqual([
      { name: 'claw_highlight_worker' },
    ]);
    await expect(
      owner.$queryRaw`SELECT rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls,
        (SELECT count(*)::int FROM pg_auth_members WHERE member = r.oid) AS memberships
        FROM pg_roles r WHERE rolname = 'claw_highlight_worker'`,
    ).resolves.toEqual([
      {
        rolsuper: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolreplication: false,
        rolbypassrls: false,
        memberships: 0,
      },
    ]);
    const wrong = new URL(workerUrl());
    wrong.password = 'not-the-derived-password';
    const stranger = client(wrong.toString());
    await expect(stranger.$queryRaw`SELECT 1`).rejects.toThrow();
    await stranger.$disconnect();
  });

  it('runs the real engine: claim, units, stages and completion', async () => {
    const { jobId } = await engineRun({});
    const job = await readJob(owner, jobId);
    expect(job.failureCode).toBeNull();
    expect(job.status).toMatch(/^COMPLETED/u);
    expect(job.finishedAt).not.toBeNull();
  }, 60_000);

  it('runs the real engine: pause, failure, cancel and delete', async () => {
    const paused = await engineRun({
      handlers: {
        [HighlightStage.ACQUIRE]: {
          runUnit: async () => ({
            kind: HighlightUnitOutcomeKind.PAUSE,
            reason: HighlightPauseReason.CREDITS,
          }),
        },
      },
    });
    expect((await readJob(owner, paused.jobId)).status).toBe('PAUSED_CREDITS');
    await owner.highlightJob.update({
      where: { id: paused.jobId },
      data: { sourceExpiresAt: new Date(Date.now() - 1000) },
    });
    const sweeping = createEngine(worker);
    await sweeping.pass();
    await sweeping.reconciler.onModuleDestroy();
    expect((await readJob(owner, paused.jobId)).status).toBe('FAILED');

    const failed = await engineRun({
      handlers: {
        [HighlightStage.SCAN]: {
          runUnit: async () => ({
            kind: HighlightUnitOutcomeKind.FAIL,
            errorCode: HighlightErrorCode.HIGHLIGHT_STAGE_FAILED,
          }),
        },
      },
    });
    expect((await readJob(owner, failed.jobId)).status).toBe('FAILED');

    const cancelled = await engineRun({}, { status: 'CANCELLING', cancelRequestedAt: new Date() });
    expect((await readJob(owner, cancelled.jobId)).status).toBe('CANCELLED');
  }, 60_000);

  it('makes every write the stages make', async () => {
    const jobId = await seedJob(owner, { status: 'RUNNING' });
    const db = worker as never;
    const media = new HighlightMediaRepository(db);
    await media.withDiskLock(async (tx) => {
      await media.reservations(tx);
      await media.assetBytesByJob(tx);
      await media.jobExists(jobId, tx);
      await media.setReservation(jobId, 10n, tx);
      await media.reservedBytes(jobId, tx);
    });
    const asset = {
      jobId,
      kind: HighlightAssetKind.SOURCE,
      relativePath: `work/${jobId}/source.mp4`,
      bytes: 1n,
      sha256: 'a',
      producerStage: StoredStage.ACQUIRE,
      expiresAt: null,
    };
    await worker.$transaction(async (tx) => {
      await media.saveSignalBucket(tx, jobId, 0, [] as never);
      await media.saveSignalBucket(tx, jobId, 0, [] as never);
      await media.findByPath(tx, asset.relativePath);
      const created = await media.createAsset(tx, asset);
      await media.replaceAsset(tx, created.id, asset);
    });
    await media.newestAsset(jobId, HighlightAssetKind.SOURCE);
    await media.liveAssets(jobId, [HighlightAssetKind.SOURCE]);

    const analysis = new HighlightAnalysisRepository(db);
    const segment = {
      seq: 0,
      startMs: 0,
      endMs: 1000,
      text: 'hi',
      language: 'en',
      isLyric: false,
      pauses: [{ startMs: 200, endMs: 500 }],
    };
    await worker.$transaction(async (tx) => {
      await analysis.saveSegment(tx, jobId, segment);
      // A second write, with nothing measured, keeps the column NULL.
      await analysis.saveSegment(tx, jobId, { ...segment, pauses: null });
      await analysis.findNeighbourSegment(tx, jobId, 1, HighlightNeighbourSide.BEFORE);
      await analysis.setSegmentText(tx, jobId, 0, 'hello');
      await analysis.removeSegment(tx, jobId, 1);
      await analysis.recordTranscriptionCost(tx, jobId, {
        key: `hl-stt:${randomUUID()}`,
        provider: 'stt',
        model: 'stt-1',
        seconds: 10,
        costMicroUsd: '5',
        latencyMs: 3,
      });
      const row = {
        unitKey: 'window:0#0',
        modelKey: 'm',
        startMs: 0,
        endMs: 1000,
        summary: 's',
        events: [],
      };
      await analysis.replaceObservations(tx, jobId, 'window:0', [row]);
      await analysis.replaceObservations(tx, jobId, 'window:0', [row]);
    });
    await analysis.listSignalData(jobId);
    await analysis.listScanResults(jobId);
    await analysis.listSpeech(jobId, { startMs: 0, endMs: 5000 });
    // Speech cost booked as the reply arrives, outside the unit's commit: once for each key, and
    // read back so a blocked piece is not sent again.
    const blockedCall = {
      key: `hl-stt-blocked:${jobId}:10011:${randomUUID()}`,
      provider: 'stt',
      model: 'stt-1',
      seconds: 9,
      costMicroUsd: null,
      latencyMs: 4,
      succeeded: false,
      estimated: true,
      inputTokens: 278,
      outputTokens: 0,
    };
    await analysis.recordSpeechCosts(jobId, [blockedCall]);
    await analysis.recordSpeechCosts(jobId, [blockedCall]);
    await expect(analysis.listBlockedPieceSeqs(jobId)).resolves.toEqual(new Set([10_011]));
    await expect(
      owner.highlightProviderCost.count({
        where: { idempotencyKey: blockedCall.key, estimated: true },
      }),
    ).resolves.toBe(1);

    const research = new HighlightResearchRepository(db);
    await worker.$transaction(async (tx) => {
      const note = { query: 'q', title: 't', snippet: 's', host: 'h', url: null };
      await research.replaceNotes(tx, jobId, 'q', [note]);
      await research.replaceNotes(tx, jobId, 'q', [note]);
      await research.saveBrief(tx, jobId, {} as never);
    });
    await research.listNotes(jobId);

    const selection = new HighlightSelectionRepository(db);
    await worker.$transaction((tx) =>
      selection.createCandidates(tx, [
        {
          jobId,
          candidateKey: 'c1',
          startMs: 0,
          endMs: 30_000,
          category: HighlightCategory.BEST_SCENE,
          reason: 'r',
        },
      ]),
    );
    const candidate = (await selection.listCandidates(jobId))[0]!;
    await worker.$transaction(async (tx) => {
      const vote = { candidateId: candidate.id, category: null, why: 'w' };
      await selection.saveVote(tx, 0, vote as never, { score: 5, details: {} });
      await selection.saveVote(tx, 0, vote as never, { score: 6, details: {} });
      await selection.countClips(tx, jobId);
      await selection.saveVerdict(tx, jobId, {
        candidateId: candidate.id,
        startMs: 0,
        endMs: 30_000,
        category: HighlightCategory.BEST_SCENE,
        finalScore: 1,
        rank: 1,
        details: {},
      } as never);
      await selection.createClip(tx, jobId, 'en', {
        candidateId: candidate.id,
        rank: 1,
        startMs: 0,
        endMs: 30_000,
        category: HighlightCategory.BEST_SCENE,
        title: 't',
        description: 'd',
        tags: 'a,b',
        explanation: {},
      } as never);
    });

    const copy = new HighlightCopyRepository(db);
    const clip = (await copy.listClips(jobId))[0]!;
    await copy.findClip(jobId, clip.id);
    await worker.$transaction((tx) =>
      copy.saveCopy(tx, jobId, clip.id, { title: 'n', description: 'd', tags: 'x' }, 'en'),
    );

    const render = new HighlightRenderRepository(db);
    const claimed = await worker.$transaction((tx) =>
      render.claimRendition(tx, {
        jobId,
        clipId: clip.id,
        aspect: WireRenditionAspect.PORTRAIT,
        renderVersion: 1,
      }),
    );
    await worker.$transaction(async (tx) => {
      await render.saveCaptions(tx, clip.id, {});
      await render.failRendition(tx, claimed!.renditionId, 'HIGHLIGHT_RENDER_FAILED');
      await render.markRenditionReady(tx, {
        renditionId: claimed!.renditionId,
        videoAssetId: 'v',
        thumbnailAssetId: null,
        captionsAssetId: null,
        sizeBytes: 1n,
        durationMs: 1,
        width: 1,
        height: 1,
        spec: {},
      } as never);
    });
    await render.isClipAlive(jobId, clip.id);

    const finalize = new HighlightFinalizeRepository();
    await worker.$transaction(async (tx) => {
      await finalize.listClips(tx, jobId);
      await finalize.failUnfinishedRenditions(tx, jobId, 'HIGHLIGHT_RENDER_FAILED');
      await finalize.applyStatuses(tx, [
        { id: clip.id, status: HighlightClipStatus.READY, errorCode: null },
      ]);
      await finalize.applyRanks(tx, [{ id: clip.id, rank: 1 }]);
    });

    const policy = new HighlightPolicyRepository(db);
    await expect(policy.findActive()).resolves.not.toBeNull();
    await expect(policy.findVersion(1)).resolves.not.toBeNull();

    await media.markDeleted(jobId, null, new Date());
    const sweep = new HighlightSweepRepository(db);
    const cutoffs = {
      now: new Date(),
      sourceEndedBefore: new Date(),
      clipsEndedBefore: null,
      jobsEndedBefore: null,
    };
    await sweep.findDueWorkAssets(cutoffs, 10);
    await sweep.markAssetsDeleted(['missing'], new Date());
    await sweep.directoryFacts([jobId], cutoffs);
  }, 60_000);

  it('purges a job being deleted, with its money rows cascading away unread', async () => {
    const jobId = await seedJob(owner, { status: 'DELETING', deleteRequestedAt: new Date() });
    await owner.highlightModelCall.create({
      data: {
        jobId,
        requestId: `hlm:${jobId}:u:0`,
        stage: 'JUDGE',
        provider: 'p',
        model: 'm',
        reply: {},
        chargedMicroUsd: 1n,
        costDisclosed: true,
      },
    });
    const purge = new HighlightPurgeRepository(worker as never);
    await purge.findCandidate(jobId);
    await purge.listAssets(jobId);
    await expect(purge.deleteWithTombstone(jobId, { status: 'DELETING' })).resolves.toBe(true);
    await expect(owner.highlightJob.count({ where: { id: jobId } })).resolves.toBe(0);
    await expect(owner.highlightModelCall.count({ where: { jobId } })).resolves.toBe(0);
    await expect(owner.highlightTombstone.count({ where: { jobId } })).resolves.toBe(1);
  }, 60_000);

  it.each([
    // Money: nothing to read, nothing to write.
    'SELECT * FROM highlight_usage_charges',
    'DELETE FROM highlight_usage_charges',
    'SELECT * FROM highlight_spend_reservations',
    'UPDATE highlight_spend_reservations SET settled_at = now()',
    'SELECT * FROM highlight_model_calls',
    'DELETE FROM highlight_model_calls',
    // ADR-255: which models replaced a failed pick is the API's alone to write and read.
    'SELECT * FROM highlight_pick_replacements',
    "INSERT INTO highlight_pick_replacements (id, job_id, position, sequence, provider, model, replaced_provider, replaced_model, reason_code, source) VALUES ('x', 'y', 0, 1, 'p', 'm', 'p', 'n', 'c', 'CATALOG')",
    // ADR-257: the user's token holds are the API's alone, as the money is.
    'SELECT * FROM highlight_token_holds',
    "INSERT INTO highlight_token_holds (id, job_id, user_id, hold_key, request_id, generation, estimated_tokens, updated_at) VALUES ('x', 'y', 'z', 'k', 'r', 0, 1, now())",
    "UPDATE highlight_token_holds SET state = 'RELEASED'",
    'DELETE FROM highlight_token_holds',
    // Who a job belongs to, what it may spend, what it costs and which models it uses.
    "UPDATE highlight_jobs SET user_id = 'victim'",
    'UPDATE highlight_jobs SET approved_max_micro_usd = 999999999999',
    'UPDATE highlight_jobs SET charged_micro_usd = 0',
    'UPDATE highlight_jobs SET policy_version = 99',
    "UPDATE highlight_jobs SET plan_slug = 'admin'",
    'UPDATE highlight_jobs SET duration_ms = 1000000000',
    'UPDATE highlight_jobs SET clip_count = 50',
    'UPDATE highlight_jobs SET cancel_requested_at = NULL',
    'UPDATE highlight_jobs SET delete_requested_at = NULL',
    "UPDATE highlight_jobs SET watch_url = 'https://evil.test'",
    "INSERT INTO highlight_jobs (id) VALUES ('forged')",
    "UPDATE highlight_job_models SET model = 'expensive'",
    "INSERT INTO highlight_job_models (id, job_id, position, provider, model) VALUES ('x','x',4,'p','m')",
    "UPDATE highlight_policy_versions SET config = '{}'",
    'DELETE FROM highlight_policy_versions',
    // Other people's secrets and the rest of Live.
    'SELECT * FROM highlight_youtube_accounts',
    'SELECT * FROM highlight_oauth_states',
    'SELECT * FROM highlight_youtube_app_config',
    'SELECT * FROM highlight_publications',
    'SELECT * FROM highlight_rights_attestations',
    'SELECT * FROM live_viewer_sessions',
    'SELECT * FROM live_usage_charges',
    'SELECT * FROM live_transcript_segments',
    'UPDATE live_policy_versions SET version = 99',
    "UPDATE highlight_tombstones SET user_id = 'victim'",
    'DELETE FROM highlight_tombstones',
    'UPDATE highlight_provider_costs SET cost_micro_usd = 0',
    'DELETE FROM highlight_provider_costs',
    // The server itself: no program, no file, no role, no way around the guards.
    "COPY (SELECT 1) TO PROGRAM 'id'",
    "SELECT pg_read_file('/etc/passwd')",
    'CREATE ROLE intruder SUPERUSER',
    'ALTER ROLE claw_highlight_worker SUPERUSER',
    'SET ROLE claw',
    'SET session_replication_role = replica',
    'ALTER TABLE highlight_jobs DISABLE TRIGGER ALL',
    'DROP TRIGGER highlight_worker_job_guard ON highlight_jobs',
    'CREATE TABLE public.intruder (id int)',
    'GRANT SELECT ON highlight_usage_charges TO claw_highlight_worker',
  ])('refuses: %s', async (statement) => {
    await expect(sql(statement)).rejects.toThrow(/permission denied|must be|42501|not permitted/iu);
  });

  it.each([
    ['COMPLETED', 'RUNNING'],
    ['COMPLETED', 'QUEUED'],
    ['FAILED', 'RUNNING'],
    ['CANCELLED', 'RUNNING'],
    ['COMPLETED_PARTIAL', 'RUNNING'],
    ['PAUSED_CREDITS', 'QUEUED'],
    ['PAUSED_CREDITS', 'RUNNING'],
    ['CANCELLING', 'RUNNING'],
    ['RUNNING', 'QUEUED'],
    ['RUNNING', 'DELETING'],
    ['COMPLETED', 'DELETING'],
    ['DELETING', 'RUNNING'],
  ])('the guard refuses to move a %s job to %s', async (from, to) => {
    const jobId = await seedJob(owner, { status: from });
    await expect(
      sql(`UPDATE highlight_jobs SET status = '${to}' WHERE id = '${jobId}'`),
    ).rejects.toThrow(/highlight engine/u);
    expect((await readJob(owner, jobId)).status).toBe(from);
  });

  it('the guards stop a rewound fence, a stray delete, a forged tombstone and a forged cost', async () => {
    const jobId = await seedJob(owner, { status: 'RUNNING', generation: 5 });
    await expect(
      sql(`UPDATE highlight_jobs SET generation = 4 WHERE id = '${jobId}'`),
    ).rejects.toThrow(/fence|generation/u);
    await expect(sql(`DELETE FROM highlight_jobs WHERE id = '${jobId}'`)).rejects.toThrow(
      /being deleted/u,
    );
    const tombstone = (id: string, user: string): string =>
      `INSERT INTO highlight_tombstones (job_id, user_id, job_created_at) VALUES ('${id}', '${user}', now())`;
    await expect(sql(tombstone(jobId, 'user-1'))).rejects.toThrow(/tombstone/u);
    await expect(sql(tombstone('nobody', 'victim'))).rejects.toThrow(/tombstone/u);
    const cost = (stage: string, amount: number): string =>
      `INSERT INTO highlight_provider_costs (id, idempotency_key, job_id, stage, provider, units, cost_micro_usd, succeeded)
       VALUES ('${randomUUID()}', '${randomUUID()}', '${jobId}', '${stage}', 'p', 1, ${String(amount)}, true)`;
    await expect(sql(cost('OBSERVE', 1))).rejects.toThrow(/speech cost/u);
    await expect(sql(cost('TRANSCRIBE', -1_000_000))).rejects.toThrow(/speech cost/u);
    // The owner (the API) is never held back by the guards.
    await owner.highlightJob.update({ where: { id: jobId }, data: { status: 'DELETING' } });
    await owner.highlightJob.delete({ where: { id: jobId } });
  });
});
