import 'reflect-metadata';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModulesContainer } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { highlightWorkerTestEnv } from '../../common/utilities/__tests__/highlight-worker-env.helper';

// The highlight worker's real root module, booted with exactly the variables production gives it.

/** Classes that hold a key, a broker or cache client, or move money. */
const NEVER_IN_THE_WORKER = [
  'PaygMeter',
  'EntitlementsAdapter',
  'RabbitMQService',
  'Redis',
  'HighlightPlatformModelClient',
  'HighlightChatGenerateClient',
  'HighlightModelCatalogClient',
  'HighlightModelRateClient',
  'HighlightResearchClient',
  'HighlightModelGatewayService',
  'HighlightPickedCallManager',
  'HighlightPickFallbackManager',
  'HighlightPickCandidateManager',
  'HighlightPickReplacementRepository',
  'HighlightPlatformCallManager',
  'HighlightChargeService',
  'HighlightPlatformChargeService',
  'HighlightFixedChargeManager',
  'HighlightSplitChargeManager',
  'HighlightSpendRepository',
  'HighlightSpendRecoveryService',
  'HighlightEventBusService',
  'HighlightRedisSweepLockService',
  'HighlightWorkerRoleService',
  'HighlightWorkerGatewayController',
  'HighlightUploaderService',
  'HighlightSecretSealerService',
  'HighlightFinishedPublisherService',
  'HighlightMediaTokenService',
  'AbuseSignalClient',
  'AuthGuard',
];

let moduleRef: TestingModule;
let directory = '';
const instances: string[] = [];
const providerNames: string[] = [];
let controllers = 0;

// Not a speed limit: the hook compiles and loads the whole worker module graph, which takes more than the
// 10 s default on a busy machine. What the tests prove is what the graph holds.
const HIGHLIGHT_GRAPH_LOAD_TIMEOUT_MS = 120_000;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'claw-worker-graph-'));
  const env = highlightWorkerTestEnv();
  // A forbidden variable the shell may carry is blank, as in the worker's compose environment.
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  for (const name of ['AUTH_SERVICE_URL', 'CHAT_SERVICE_URL', 'CONNECTOR_SERVICE_URL']) {
    vi.stubEnv(name, undefined);
  }
  vi.resetModules();
  const { HighlightWorkerModule } = await import('../highlight-worker.module');
  const { PrismaService } = await import('../../infrastructure/database/prisma/prisma.service');
  const { HIGHLIGHT_HEARTBEAT_FILE_PATH } =
    await import('../../modules/highlights/engine/constants/highlight-engine-runtime.constants');
  moduleRef = await Test.createTestingModule({ imports: [HighlightWorkerModule] })
    .overrideProvider(PrismaService)
    .useValue({})
    .overrideProvider(HIGHLIGHT_HEARTBEAT_FILE_PATH)
    .useValue(join(directory, '.heartbeat'))
    .compile();
  await moduleRef.init();
  for (const module of moduleRef.get(ModulesContainer, { strict: false }).values()) {
    controllers += module.controllers.size;
    for (const wrapper of module.providers.values()) {
      providerNames.push(String(wrapper.name));
      const instance: unknown = wrapper.instance;
      if (typeof instance === 'object' && instance !== null) {
        instances.push(instance.constructor.name);
      }
    }
  }
}, HIGHLIGHT_GRAPH_LOAD_TIMEOUT_MS);

afterAll(async () => {
  await moduleRef.close();
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

describe('the highlight worker module', () => {
  it('registers every stage, so the engine is ready without the API modules', async () => {
    const { HIGHLIGHT_ENGINE_HEALTH_PORT } =
      await import('../../modules/highlights/contracts/constants/highlight-tokens.constants');
    const health = moduleRef.get<{ health(): { state: string; missingStages: string[] } }>(
      HIGHLIGHT_ENGINE_HEALTH_PORT,
      { strict: false },
    );
    expect(health.health()).toEqual({ state: 'ready', missingStages: [] });
  });

  it('constructs no class that holds a key, a broker, a cache or money', () => {
    expect(instances.length).toBeGreaterThan(50);
    expect(instances.filter((name) => NEVER_IN_THE_WORKER.includes(name))).toEqual([]);
    expect(providerNames).not.toContain('LIVE_REDIS_CLIENT');
    expect(providerNames.filter((name) => name.includes('RabbitMQ'))).toEqual([]);
  });

  it('runs the isolated upload check (ADR-259): the scanner client, the check and its loop, no HTTP and no key', () => {
    for (const name of [
      'HighlightClamdClient',
      'HighlightUploadCheckService',
      'HighlightUploadCheckLoopService',
      'HighlightUploadCheckRepository',
    ]) {
      expect(instances).toContain(name);
    }
    // The API's upload routes, sweeper and token signer never load here.
    expect(instances).not.toContain('HighlightUploadRouteService');
    expect(instances).not.toContain('HighlightUploadSweeperService');
    expect(instances).not.toContain('HighlightUploadTokenService');
  });

  it('hands ACQUIRE the scanner of a link download (G3): an optional port that is missing would retry every link job forever', async () => {
    const { HighlightAcquireStageService } =
      await import('../../modules/highlights/media/services/highlight-acquire-stage.service');
    const stage = moduleRef.get(HighlightAcquireStageService, { strict: false }) as unknown as {
      scanner?: object;
    };
    expect(stage.scanner?.constructor.name).toBe('HighlightSourceScanService');
  });

  it('has no route at all, so no gateway and nothing that listens', () => {
    expect(controllers).toBe(0);
  });

  it('takes every keyed port from a gateway adapter', async () => {
    const tokens =
      await import('../../modules/highlights/contracts/constants/highlight-tokens.constants');
    const { HighlightTranscriptionClient } =
      await import('../../modules/highlights/analysis/clients/highlight-transcription.client');
    const nameOf = (token: symbol): string =>
      moduleRef.get<object>(token, { strict: false }).constructor.name;
    expect(nameOf(tokens.HIGHLIGHT_CHARGE_PORT)).toBe('HighlightRemoteChargeService');
    expect(nameOf(tokens.HIGHLIGHT_MODEL_GATEWAY_PORT)).toBe('HighlightRemoteModelGatewayService');
    expect(nameOf(tokens.HIGHLIGHT_RESEARCH_PORT)).toBe('HighlightRemoteResearchService');
    expect(nameOf(tokens.HIGHLIGHT_EVENT_PORT)).toBe('HighlightRemoteEventService');
    expect(moduleRef.get(HighlightTranscriptionClient, { strict: false }).constructor.name).toBe(
      'HighlightRemoteTranscriptionClient',
    );
  });

  it('hears a chosen clip again through the gateway: the port is the worker cutter and the caption stage holds it', async () => {
    const { HIGHLIGHT_CLIP_SPEECH_PORT } =
      await import('../../modules/highlights/render/constants/highlight-render-tokens.constants');
    const { HighlightCaptionManager } =
      await import('../../modules/highlights/render/managers/highlight-caption.manager');
    const { HighlightTranscriptionClient } =
      await import('../../modules/highlights/analysis/clients/highlight-transcription.client');
    const port = moduleRef.get<object>(HIGHLIGHT_CLIP_SPEECH_PORT, { strict: false });
    expect(port.constructor.name).toBe('HighlightClipSpeechManager');
    // It speaks through the worker's gateway client, which holds no key, prompt or model.
    expect((port as { client: object }).client).toBe(
      moduleRef.get(HighlightTranscriptionClient, { strict: false }),
    );
    expect((port as { client: object }).client.constructor.name).toBe(
      'HighlightRemoteTranscriptionClient',
    );
    const captions = moduleRef.get(HighlightCaptionManager, { strict: false }) as unknown as {
      clipSpeech?: object;
    };
    expect(captions.clipSpeech).toBe(port);
  });

  it('sends every download and direct request through the egress proxy', async () => {
    const { EGRESS_UPSTREAM } = await import('../../modules/sources/constants/egress.constants');
    expect(moduleRef.get(EGRESS_UPSTREAM, { strict: false })).toEqual({
      host: 'egress.test',
      port: 3128,
    });
  });

  it('has a configuration with no secret of the platform in it', async () => {
    const { AppConfig } = await import('../config/app.config');
    const config = AppConfig.get();
    expect(config.INTER_SERVICE_AUTH_TOKEN).toBe('');
    expect(config.JWT_SECRET).toBeUndefined();
    expect(config.ENCRYPTION_KEY).toBeUndefined();
    expect(config.REDIS_URL).toBe('');
    expect(config.RABBITMQ_URL).toBe('');
    expect(new URL(config.LIVE_DATABASE_URL).username).toBe('claw_highlight_worker');
  });
});
