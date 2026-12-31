import { mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HighlightStage } from '@claw/shared-types';
import { Logger } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { highlightWorkerTestEnv } from '../../../../common/utilities/__tests__/highlight-worker-env.helper';
import { HighlightEngineState } from '../../contracts/enums/highlight-engine-state.enum';
import {
  HIGHLIGHT_DEFAULT_ENGINE_TIMINGS,
  HIGHLIGHT_HEARTBEAT_FILE,
} from '../constants/highlight-engine-runtime.constants';
import { HighlightEngineHealthService } from '../services/highlight-engine-health.service';
import { HighlightEnginePortsService } from '../services/highlight-engine-ports.service';
import { HighlightStageRegistryService } from '../services/highlight-stage-registry.service';
import {
  closePrisma,
  createEngine,
  createPrisma,
  type Engine,
  fakeHandler,
  freshPrisma,
  readJob,
  seedJob,
  waitFor,
} from './support/highlight-engine-world';

// When the engine runs at all: LIVE_ROLE, missing stages and ports, the registry rules and the
// worker heartbeat file the container healthcheck reads.
function useRole(role: string): void {
  vi.stubEnv('LIVE_ROLE', role);
  vi.stubEnv('LIVE_DATABASE_URL', 'postgresql://localhost:5432/claw_live');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
  vi.stubEnv('AUTH_SERVICE_URL', 'http://auth.test');
  vi.stubEnv('CHAT_SERVICE_URL', 'http://chat.test');
  vi.stubEnv('CONNECTOR_SERVICE_URL', 'http://connector.test');
  vi.stubEnv('FILE_SERVICE_URL', 'http://file.test');
  vi.stubEnv('FILE_GENERATION_SERVICE_URL', 'http://file-generation.test');
  vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', 't'.repeat(32));
  vi.stubEnv('JWT_SECRET', role === 'highlight-worker' ? '' : 'j'.repeat(32));
  vi.stubEnv('ENCRYPTION_KEY', '');
  if (role === 'highlight-worker') {
    for (const [name, value] of Object.entries(highlightWorkerTestEnv())) vi.stubEnv(name, value);
  }
  AppConfig.validate();
}

let directory = '';
let heartbeatPath = '';
const engines: Engine[] = [];
let prisma = createPrisma();

function build(): Engine {
  const engine = createEngine(prisma, { heartbeatPath });
  engines.push(engine);
  return engine;
}

async function backdate(when: Date): Promise<void> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file in this spec's own temp directory
  await utimes(heartbeatPath, when, when);
}

async function modifiedAt(): Promise<number | null> {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file in this spec's own temp directory
    return (await stat(heartbeatPath)).mtimeMs;
  } catch {
    return null;
  }
}

beforeEach(async () => {
  // Empty for each spec: a claim loop takes any job in the store.
  prisma = await freshPrisma(prisma);
  directory = await mkdtemp(join(tmpdir(), 'claw-highlight-heartbeat-'));
  heartbeatPath = join(directory, '.heartbeat');
});
afterEach(async () => {
  await Promise.all(engines.splice(0).map((engine) => engine.reconciler.onModuleDestroy()));
  await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closePrisma(prisma);
});

describe('stage registry', () => {
  it('throws on a duplicate stage, which fails the boot', () => {
    const registry = new HighlightStageRegistryService();
    registry.register(fakeHandler(HighlightStage.SCAN));

    expect(() => registry.register(fakeHandler(HighlightStage.SCAN))).toThrow(
      'HIGHLIGHT_STAGE_DUPLICATE: SCAN',
    );
  });

  it('lists missing stages in running order', () => {
    const registry = new HighlightStageRegistryService();
    registry.register(fakeHandler(HighlightStage.ACQUIRE));

    expect(registry.missingStages()).toHaveLength(10);
    expect(registry.missingStages()[0]).toBe(HighlightStage.PREFLIGHT);
    expect(() => registry.handler(HighlightStage.SCAN)).toThrow('HIGHLIGHT_STAGE_MISSING');
  });
});

describe('engine health', () => {
  it('is off for the api role and never starts the loop or the heartbeat', async () => {
    useRole('api');
    const engine = build();
    const jobId = await seedJob(engine.prisma);

    engine.reconciler.onApplicationBootstrap();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(engine.health.health()).toEqual({ state: HighlightEngineState.OFF, missingStages: [] });
    expect(await modifiedAt()).toBeNull();
    expect((await readJob(engine.prisma, jobId)).generation).toBe(0);
  });

  it.each(['highlight-worker', 'all'])('is ready and claims jobs for %s', async (role) => {
    useRole(role);
    const engine = build();
    const jobId = await seedJob(engine.prisma);

    engine.reconciler.onApplicationBootstrap();

    expect(engine.health.health().state).toBe(HighlightEngineState.READY);
    await waitFor(
      async () => (await readJob(engine.prisma, jobId)).status === 'COMPLETED',
      'the loop to finish the job',
    );
  });

  it('is degraded with a missing stage: no claim, one error log, heartbeat still written', async () => {
    useRole('highlight-worker');
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const registry = new HighlightStageRegistryService();
    registry.register(fakeHandler(HighlightStage.PREFLIGHT));
    const ports = new HighlightEnginePortsService({} as never, {} as never);
    const health = new HighlightEngineHealthService(registry, ports);

    expect(health.health().state).toBe(HighlightEngineState.DEGRADED);
    expect(health.health().missingStages).toContain(HighlightStage.FINALIZE);

    const engine = build();
    vi.spyOn(engine.health, 'health').mockReturnValue(health.health());
    const jobId = await seedJob(engine.prisma);
    engine.reconciler.onApplicationBootstrap();
    await waitFor(async () => (await modifiedAt()) !== null, 'the heartbeat');
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0]?.[0]).toContain('FINALIZE');
    expect((await readJob(engine.prisma, jobId)).generation).toBe(0);
  });

  it('is degraded, not crashed, while the policy and deletion ports are missing', () => {
    useRole('all');
    const ports = new HighlightEnginePortsService();
    const registry = new HighlightStageRegistryService();

    expect(ports.missing()).toEqual(['HIGHLIGHT_POLICY_PORT', 'HIGHLIGHT_DELETION_PORT']);
    expect(new HighlightEngineHealthService(registry, ports).health().state).toBe(
      HighlightEngineState.DEGRADED,
    );
    expect(() => ports.policy()).toThrow('HIGHLIGHT_POLICY_PORT_MISSING');
    expect(() => ports.deletion()).toThrow('HIGHLIGHT_DELETION_PORT_MISSING');
  });
});

describe('worker heartbeat file', () => {
  it('is the file and the cadence the container healthcheck expects', () => {
    expect(HIGHLIGHT_HEARTBEAT_FILE).toBe('/var/lib/claw-highlights/work/.heartbeat');
    expect(HIGHLIGHT_DEFAULT_ENGINE_TIMINGS.heartbeatMs).toBe(10_000);
    expect(HIGHLIGHT_DEFAULT_ENGINE_TIMINGS).toMatchObject({
      leaseMs: 60_000,
      reconcileMs: 5000,
    });
    // Docker stops the worker after 30 s.
    expect(HIGHLIGHT_DEFAULT_ENGINE_TIMINGS.shutdownGraceMs).toBeLessThan(30_000);
  });

  it('is written at start, kept fresh, and left alone after shutdown', async () => {
    useRole('highlight-worker');
    const engine = build();
    engine.reconciler.onApplicationBootstrap();
    await waitFor(async () => (await modifiedAt()) !== null, 'the first beat');
    const stale = new Date(Date.now() - 120_000);
    await backdate(stale);

    await waitFor(async () => Date.now() - ((await modifiedAt()) ?? 0) < 60_000, 'a fresh beat');

    await engine.reconciler.onModuleDestroy();
    // A beat that was already being written may still land, late on a busy machine. After that the
    // file must stay old; a heartbeat that keeps running never passes.
    await waitFor(async () => {
      await backdate(stale);
      await new Promise((resolve) => setTimeout(resolve, 100));
      return Date.now() - ((await modifiedAt()) ?? 0) > 60_000;
    }, 'the beats to stop');
  });

  it('logs an unwritable path once, not every beat', async () => {
    useRole('highlight-worker');
    heartbeatPath = join(directory, 'no-such-directory', '.heartbeat');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const engine = build();

    engine.reconciler.onApplicationBootstrap();
    await new Promise((resolve) => setTimeout(resolve, 200));

    const beats = warn.mock.calls.filter(([line]) => String(line).includes('heartbeat file'));
    expect(beats).toHaveLength(1);
  });
});
