import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { Global, type INestApplication, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { AuthGuard } from '@claw/shared-auth';
import { ModelCostClass } from '@claw/shared-types';
import { vi } from 'vitest';

import { testWorkerToken } from '../../../../../common/utilities/__tests__/highlight-worker-env.helper';
import { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { LIVE_REDIS_CLIENT } from '../../../../../infrastructure/redis/constants/redis.constants';
import { FakeAuthCredit } from '../../../billing/__tests__/helpers/fake-auth-credit.helper';
import { FakeHighlightMoneyDb } from '../../../billing/__tests__/helpers/fake-highlight-money-db.helper';
import { HighlightBillingModule } from '../../../billing/highlight-billing.module';
import {
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_LEASE_BOARD,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_RESEARCH_PORT,
} from '../../../contracts/constants/highlight-tokens.constants';
import { HighlightLeaseBoardService } from '../../../engine/services/highlight-lease-board.service';
import { HighlightModelsModule } from '../../../models/highlight-models.module';
import { HighlightSourceFetchConfigService } from '../../../source-fetch/services/highlight-source-fetch-config.service';
import { HighlightSourceFetchService } from '../../../source-fetch/services/highlight-source-fetch.service';
import { HighlightTokensModule } from '../../../tokens/highlight-tokens.module';
import { HighlightResearchClient } from '../../../research/clients/highlight-research.client';
import { HighlightGatewayTransportClient } from '../../../worker/clients/highlight-gateway-transport.client';
import { HighlightGatewayClient } from '../../../worker/clients/highlight-gateway.client';
import { HighlightRemoteTranscriptionClient } from '../../../worker/clients/highlight-remote-transcription.client';
import { HighlightRemoteChargeService } from '../../../worker/services/highlight-remote-charge.service';
import { HighlightRemoteEventService } from '../../../worker/services/highlight-remote-event.service';
import { HighlightRemoteModelGatewayService } from '../../../worker/services/highlight-remote-model-gateway.service';
import { HighlightRemoteResearchService } from '../../../worker/services/highlight-remote-research.service';
import { HighlightRemoteSourceLinkService } from '../../../worker/services/highlight-remote-source-link.service';
import { HighlightWorkerLeaseService } from '../../../worker/services/highlight-worker-lease.service';
import { HIGHLIGHT_GATEWAY_URL_PREFIX } from '../../constants/highlight-gateway.constants';
import { HighlightGatewayModule } from '../../highlight-gateway.module';
import { mountHighlightWorkerGatewayBody } from '../../utilities/highlight-gateway-body.utility';
import { fakeGatewayPrisma, type FakeGatewayRows } from './fake-gateway-db';

/** The inter-service token of the API side; the worker side must never send it. */
export const INTER_SERVICE_TOKEN = Array.from({ length: 5 }, () => 'inter-abc').join('-');
export const WORKER_TOKEN = testWorkerToken();
export const PRICE_PER_MINUTE = 12_000;
export const PRICE_PER_RENDITION = 30_000;
export const JOB_ID = 'job1';
export const WORKER_OWNER = 'worker-1';
export const PROVIDER_KEY = Array.from({ length: 4 }, () => 'provkey').join('.');

/** One config object both roles read: the worker's code reads only its URL and token from it. */
export const testConfig: Record<string, unknown> = {
  NODE_ENV: 'test',
  LIVE_ROLE: 'all',
  AUTH_SERVICE_URL: 'http://auth.test',
  CHAT_SERVICE_URL: 'http://chat.test',
  CONNECTOR_SERVICE_URL: 'http://connector.test',
  ROUTING_SERVICE_URL: 'http://routing.test',
  FILE_SERVICE_URL: 'http://file.test',
  RESEARCH_SERVICE_URL: 'http://research.test',
  INTER_SERVICE_AUTH_TOKEN: INTER_SERVICE_TOKEN,
  HIGHLIGHT_WORKER_TOKEN: WORKER_TOKEN,
  LIVE_SERVICE_URL: 'http://127.0.0.1:1',
};

export type OutboundCall = {
  url: string;
  authorization: string;
  body: Record<string, unknown> | null;
};

function modelCost(url: string): Response {
  const [provider, model] = url.split('/').slice(-2);
  return Response.json({
    provider,
    model,
    version: 1,
    currency: 'USD',
    inputPerMillionMicroUsd: 1_000_000,
    outputPerMillionMicroUsd: 2_000_000,
    cachedInputPerMillionMicroUsd: null,
    cacheWritePerMillionMicroUsd: null,
    reasoningPerMillionMicroUsd: null,
    imagePerUnitMicroUsd: null,
    audioPerUnitMicroUsd: null,
    videoPerUnitMicroUsd: null,
    toolCallPerUnitMicroUsd: null,
    searchCallPerUnitMicroUsd: null,
    costClass: ModelCostClass.STANDARD,
    isAdminOverride: false,
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    lastVerifiedAt: null,
    source: 'test',
    isPriced: true,
    isFallbackRate: false,
  });
}

/** Every service the API calls with a key, faked at `fetch`. The worker never uses fetch. */
export class FakeOutside {
  readonly auth = new FakeAuthCredit();
  readonly calls: OutboundCall[] = [];
  chatReply = '{"scores":[]}';
  platformReply = '{"summary":"seen","events":[]}';
  /** When set, chat waits for it before it answers. */
  chatGate: Promise<void> | null = null;

  callsTo(host: string): OutboundCall[] {
    return this.calls.filter((call) => call.url.startsWith(`http://${host}/`));
  }

  fetch = async (input: string | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input);
    const headers = new Headers(init.headers);
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as never) : null;
    this.calls.push({ url, authorization: headers.get('authorization') ?? '', body });
    const host = new URL(url).host;
    if (host === 'auth.test') return this.auth.fetch(url, { body: String(init.body) });
    if (host === 'routing.test') return modelCost(url);
    if (host === 'chat.test') {
      if (this.chatGate !== null) await this.chatGate;
      return Response.json({
        content: this.chatReply,
        inputTokens: 10,
        outputTokens: 5,
        clamped: false,
        costMicroUsd: 42,
      });
    }
    if (host === 'connector.test') {
      return Response.json({ apiKey: PROVIDER_KEY, baseUrl: 'http://provider.test/v1' });
    }
    if (host === 'provider.test') {
      return Response.json({
        choices: [{ message: { content: this.platformReply } }],
        message: { content: this.platformReply },
        usage: { prompt_tokens: 100, completion_tokens: 20 },
      });
    }
    if (host === 'research.test') {
      return Response.json({
        status: 'COMPLETED',
        bundle: {
          items: [{ title: 'A match report', url: 'https://example.org/a', snippet: 'A goal' }],
        },
      });
    }
    return Response.json({
      text: 'hello',
      language: 'en',
      provider: 'stt',
      model: 'stt-1',
      durationSeconds: 12,
      costMicroUsd: 7,
      costKnown: true,
      noSpeech: false,
    });
  };
}

/**
 * The paid fetch service, faked at its two classes (the vendor is outside this repo's reach): what the
 * gateway manager reads from them, and every call it made.
 */
export const sourceFetchFake = {
  isReady: true,
  settings: { maxAttemptsPerJob: 2, quality: 720 } as {
    maxAttemptsPerJob: number;
    quality: 360 | 480 | 720 | 1080;
  } | null,
  link: {
    url: 'https://files.fastsaver.io/v/abc.mp4?sig=secret-signature',
    extension: 'mp4',
    height: 720,
  } as {
    url: string;
    extension: string;
    height: number;
  } | null,
  /** The vendor answers nothing to this many asks before it answers `link`. */
  missesFirst: 0,
  /** An admin switches the feature off while a missed ask is answered. */
  switchOffOnMiss: false,
  linkCalls: [] as Array<{ watchUrl: string; maxHeight: number }>,
};

/** The fake Redis counters; a test that counts from zero clears them. */
export const redisCounters = new Map<string, number>();

function fakeRedis(): Record<string, unknown> {
  const leases = new Map<string, string>();
  return {
    incr: async (key: string) => {
      const next = (redisCounters.get(key) ?? 0) + 1;
      redisCounters.set(key, next);
      return next;
    },
    expire: async () => 1,
    // The pick lease (ADR-257): a free key is taken, and the release script deletes it.
    set: async (key: string, owner: string) => {
      if (leases.has(key)) return null;
      leases.set(key, owner);
      return 'OK';
    },
    eval: async (_script: string, _keys: number, key: string, owner: string) => {
      if (leases.get(key) !== owner) return 0;
      leases.delete(key);
      return 1;
    },
  };
}

export function seedJobRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: JOB_ID,
    userId: 'user1',
    planSlug: 'pro',
    status: 'RUNNING',
    generation: 3,
    leaseOwner: WORKER_OWNER,
    leaseExpiresAt: new Date(Date.now() + 60_000),
    updatedAt: new Date(),
    approvedMaxMicroUsd: 2_000_000n,
    chargedMicroUsd: 0n,
    policyVersion: 1,
    durationMs: 20 * 60_000,
    watchUrl: 'https://www.youtube.com/watch?v=abc',
    sourceKind: 'LINK',
    clipCount: 2,
    aspect: 'PORTRAIT',
    outputLanguage: 'en',
    cancelRequestedAt: null,
    deleteRequestedAt: null,
    models: [
      { position: 0, provider: 'GEMINI', model: 'gemini-pick-0' },
      { position: 1, provider: 'OPENAI', model: 'openai-pick-1' },
    ],
    ...overrides,
  };
}

export type TwoRoles = {
  api: INestApplication;
  worker: TestingModule;
  outside: FakeOutside;
  money: FakeHighlightMoneyDb;
  rows: FakeGatewayRows;
  published: Array<{ jobId: string; event: unknown }>;
  discarded: string[];
  /** The Authorization header of every request that reached the API. */
  seenAuthorizations: string[];
  /** Gateway path to the number of next answers to drop after the handler ran. */
  lose: Map<string, number>;
  board: HighlightLeaseBoardService;
  charge: HighlightRemoteChargeService;
  models: HighlightRemoteModelGatewayService;
  research: HighlightRemoteResearchService;
  sourceLink: HighlightRemoteSourceLinkService;
  speech: HighlightRemoteTranscriptionClient;
  events: HighlightRemoteEventService;
  gateway: HighlightGatewayClient;
  baseUrl: string;
  close(): Promise<void>;
};

const POLICY_PLAN = {
  enabled: true,
  priceMicroUsdPerSourceMinute: PRICE_PER_MINUTE,
  priceMicroUsdPerRendition: PRICE_PER_RENDITION,
};

/** The pinned policy's picture limit. */
export const policyHeight = { value: 1080 };

/** What an operator can flip while a job runs. */
export const policySwitches = { featureEnabled: true, killSwitch: false, unreadable: false };

function policyPort(): Record<string, unknown> {
  const free = { ...POLICY_PLAN, priceMicroUsdPerSourceMinute: 0, priceMicroUsdPerRendition: 0 };
  const config = {
    plans: { pro: POLICY_PLAN, free },
    defaultPlan: POLICY_PLAN,
    platformDailyBudgetMicroUsd: 50_000_000,
    // The picture limit of the policy a job pinned; a spec lowers it to see the cap.
    get maxSourceHeight(): number {
      return policyHeight.value;
    },
    platformModelChains: {
      vision: [{ connector: 'GEMINI', model: 'platform-vision', style: 'OPENAI_COMPAT' }],
      text: [{ connector: 'GEMINI', model: 'platform-text', style: 'OPENAI_COMPAT' }],
    },
  };
  return {
    byVersion: async () => ({ version: 1, config }),
    active: async () => {
      if (policySwitches.unreadable) throw new Error('policy unreadable');
      return { version: 1, config: { ...config, ...policySwitches } };
    },
    planPolicy: (_config: unknown, slug: string) =>
      new Map(Object.entries(config.plans)).get(slug) ?? config.defaultPlan,
  };
}

export async function startTwoRoles(): Promise<TwoRoles> {
  const outside = new FakeOutside();
  vi.stubGlobal('fetch', outside.fetch);
  const money = new FakeHighlightMoneyDb();
  money.addJob(seedJobRow());
  const rows: FakeGatewayRows = { tombstones: [], units: [], renditions: [], clips: [] };
  const published: TwoRoles['published'] = [];
  const discarded: string[] = [];

  @Global()
  @Module({
    providers: [
      { provide: PrismaService, useValue: fakeGatewayPrisma(money, rows) },
      { provide: LIVE_REDIS_CLIENT, useValue: fakeRedis() },
      { provide: HIGHLIGHT_POLICY_PORT, useValue: policyPort() },
      {
        provide: HIGHLIGHT_EVENT_PORT,
        useValue: {
          publish: async (jobId: string, event: unknown) => {
            published.push({ jobId, event });
          },
          discard: async (jobId: string) => {
            discarded.push(jobId);
          },
        },
      },
      HighlightResearchClient,
      { provide: HIGHLIGHT_RESEARCH_PORT, useExisting: HighlightResearchClient },
      {
        provide: HighlightSourceFetchService,
        useValue: {
          isReady: async () => sourceFetchFake.isReady,
          linkFor: async (watchUrl: string, maxHeight: number) => {
            sourceFetchFake.linkCalls.push({ watchUrl, maxHeight });
            if (sourceFetchFake.missesFirst > 0) {
              sourceFetchFake.missesFirst -= 1;
              if (sourceFetchFake.switchOffOnMiss) sourceFetchFake.isReady = false;
              return null;
            }
            return sourceFetchFake.link;
          },
        },
      },
      {
        provide: HighlightSourceFetchConfigService,
        useValue: { settings: async () => sourceFetchFake.settings },
      },
    ],
    exports: [
      HighlightSourceFetchService,
      HighlightSourceFetchConfigService,
      PrismaService,
      LIVE_REDIS_CLIENT,
      HIGHLIGHT_POLICY_PORT,
      HIGHLIGHT_EVENT_PORT,
      HIGHLIGHT_RESEARCH_PORT,
    ],
  })
  class ApiEdgesModule {}

  // The API role: the real billing, models and gateway modules behind the real global JWT guard.
  const apiModule = await Test.createTestingModule({
    imports: [
      ApiEdgesModule,
      HighlightBillingModule,
      HighlightModelsModule,
      HighlightTokensModule,
      HighlightGatewayModule,
    ],
    providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
  }).compile();
  const api = apiModule.createNestApplication();
  const seenAuthorizations: string[] = [];
  const lose = new Map<string, number>();
  api.use((request: IncomingMessage, response: ServerResponse, next: () => void) => {
    seenAuthorizations.push(request.headers.authorization ?? '');
    const path = (request.url ?? '').replace(`${HIGHLIGHT_GATEWAY_URL_PREFIX}/`, '');
    const remaining = lose.get(path) ?? 0;
    if (remaining > 0) {
      lose.set(path, remaining - 1);
      // The handler runs to the end; its answer never reaches the worker.
      response.end = ((): ServerResponse => {
        request.socket.destroy();
        return response;
      }) as ServerResponse['end'];
    }
    next();
  });
  mountHighlightWorkerGatewayBody(api);
  api.setGlobalPrefix('api/v1');
  await api.listen(0, '127.0.0.1');
  const { port } = api.getHttpServer().address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${String(port)}`;
  testConfig['LIVE_SERVICE_URL'] = baseUrl;

  // The worker role: its own adapters, and the engine's lease board.
  const board = new HighlightLeaseBoardService();
  board.hold({ jobId: JOB_ID, generation: 3, owner: WORKER_OWNER });
  const worker = await Test.createTestingModule({
    providers: [
      HighlightGatewayTransportClient,
      HighlightGatewayClient,
      HighlightWorkerLeaseService,
      HighlightRemoteChargeService,
      HighlightRemoteModelGatewayService,
      HighlightRemoteResearchService,
      HighlightRemoteSourceLinkService,
      HighlightRemoteTranscriptionClient,
      HighlightRemoteEventService,
      { provide: HIGHLIGHT_LEASE_BOARD, useValue: board },
    ],
  }).compile();

  return {
    api,
    worker,
    outside,
    money,
    rows,
    published,
    discarded,
    seenAuthorizations,
    lose,
    board,
    charge: worker.get(HighlightRemoteChargeService),
    models: worker.get(HighlightRemoteModelGatewayService),
    research: worker.get(HighlightRemoteResearchService),
    sourceLink: worker.get(HighlightRemoteSourceLinkService),
    speech: worker.get(HighlightRemoteTranscriptionClient),
    events: worker.get(HighlightRemoteEventService),
    gateway: worker.get(HighlightGatewayClient),
    baseUrl,
    close: async () => {
      await worker.close();
      await api.close();
      vi.unstubAllGlobals();
    },
  };
}
