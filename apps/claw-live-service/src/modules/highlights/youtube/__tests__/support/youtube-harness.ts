import { createRequire } from 'node:module';
import { Readable } from 'node:stream';

import {
  type CanActivate,
  type ExecutionContext,
  Global,
  type INestApplication,
  Injectable,
  Module,
} from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { APP_GUARD } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  FeatureAccessState,
  type HighlightPolicyConfig,
  type HighlightPolicySettings,
  Permission,
} from '@claw/shared-types';
import type { Request } from 'express';

import { highlightWorkerTestEnv } from '../../../../../common/utilities/__tests__/highlight-worker-env.helper';
import { AppConfig } from '../../../../../app/config/app.config';
import { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import {
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_EVENT_PORT,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_PUBLICATION_PORT,
  HIGHLIGHT_RIGHTS_PORT,
} from '../../../contracts/constants/highlight-tokens.constants';
import type { ClipStorePort } from '../../../contracts/ports/highlight-clip-store.port';
import type { PublicationPort } from '../../../contracts/ports/highlight-publication.port';
import {
  HIGHLIGHT_YOUTUBE_ENDPOINTS,
  HIGHLIGHT_YOUTUBE_TIMINGS,
} from '../../constants/highlight-youtube.constants';
import { HighlightYoutubeModule } from '../../highlight-youtube.module';
import { HighlightUploaderService } from '../../services/highlight-uploader.service';
import { HighlightSecretSealerService } from '../../../shared/services/highlight-secret-sealer.service';
import { highlightRefreshTokenAad } from '../../utilities/highlight-youtube-aad.utility';
import { FakeGoogle } from './fake-google';
import { FakeYoutubeDb } from './fake-youtube-db';
import type { FakeRow } from '../../../jobs/__tests__/fixtures/highlight-fake-table.fixture';

const require = createRequire(import.meta.url);

export const ALICE = 'user-alice';
export const BOB = 'user-bob';
export const ADMIN = 'user-admin';
export const HOSTNAME = 'claw.test';
export const REDIRECT_URI = `https://${HOSTNAME}/highlights/youtube/callback`;
export const CLIENT_ID = '1234-fake.apps.googleusercontent.com';
export const TEST_KEY = 'ab'.repeat(32);

export type CallOptions = { user?: string; body?: unknown; headers?: Record<string, string> };
export type CallResult = { status: number; body: FakeRow; text: string };

export const TEST_TIMINGS = {
  tickMs: 3_600_000,
  requestTimeoutMs: 5000,
  chunkTimeoutMs: 5000,
  chunkBytes: 4,
  retryBaseMs: 1,
  retryMaxMs: 2,
  refreshWaitMs: 2,
};

export function stubYoutubeEnv(role: string = 'api'): void {
  const env: Record<string, string> = {
    NODE_ENV: 'test',
    LIVE_ROLE: role,
    LIVE_DATABASE_URL: 'postgresql://localhost:5432/claw_live',
    REDIS_URL: 'redis://localhost:6379',
    AUTH_SERVICE_URL: 'https://auth-service:4001',
    CHAT_SERVICE_URL: 'https://chat-service:4002',
    CONNECTOR_SERVICE_URL: 'https://connector-service:4003',
    FILE_SERVICE_URL: 'https://file-service:4005',
    FILE_GENERATION_SERVICE_URL: 'https://file-generation-service:4013',
    INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(32),
    JWT_SECRET: 'y'.repeat(32),
    ENCRYPTION_KEY: role === 'highlight-worker' ? '' : TEST_KEY,
    CLAW_HOSTNAME: HOSTNAME,
  };
  // A worker run before this one left the variables the worker refuses blank: drop them.
  for (const name of Object.keys(highlightWorkerTestEnv())) vi.stubEnv(name, undefined);
  const used = role === 'highlight-worker' ? { ...env, ...highlightWorkerTestEnv() } : env;
  for (const [name, value] of Object.entries(used)) vi.stubEnv(name, value);
  AppConfig.validate();
}

export function openPolicy(overrides: Partial<HighlightPolicyConfig> = {}): HighlightPolicyConfig {
  const seeder = require('../../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
    DEFAULT_POLICY_CONFIG: HighlightPolicyConfig;
  };
  return {
    ...structuredClone(seeder.DEFAULT_POLICY_CONFIG),
    featureEnabled: true,
    uploadsEnabled: true,
    ...overrides,
  };
}

/** What SELECT stores for a clip that passed every check: only such a clip uploads by itself. */
export function cleanExplanation(overrides: Record<string, unknown> = {}): FakeRow {
  return {
    reason: 'A clear moment with a payoff',
    evidence: [{ atMs: 1000, note: 'The play' }],
    proposedBy: 3,
    jurorCount: 3,
    agreement: 'HIGH',
    boundary: 'SOFT',
    verification: 'PASS',
    flags: [],
    ...overrides,
  };
}

/** Stands in for the AuthGuard: `x-test-user` names the signed-in account. */
@Injectable()
export class HeaderUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request & { user?: unknown }>();
    const id = request.header('x-test-user');
    if (id !== undefined) request.user = { id, role: id === ADMIN ? 'ADMIN' : 'USER' };
    return true;
  }
}

/**
 * The real youtube module in a real Nest application over HTTP, against the fake Google. Faked:
 * the database, RabbitMQ, entitlements and the other packages' ports.
 */
export class YoutubeHarness {
  readonly db = new FakeYoutubeDb();
  readonly google = new FakeGoogle();
  readonly files = new Map<string, Buffer>();
  readonly published = vi.fn(async (_pattern: string, _payload: unknown): Promise<void> => {});
  readonly frames = vi.fn(async (_jobId: string, _frame: unknown): Promise<void> => {});
  readonly attested = vi.fn(async (_userId: string, _jobId: string) => true);
  readonly permissions = new Map<string, Permission[]>([
    [ALICE, [Permission.HIGHLIGHTS_USE]],
    [BOB, [Permission.HIGHLIGHTS_USE]],
    [ADMIN, [Permission.HIGHLIGHTS_USE, Permission.ADMIN_HIGHLIGHTS_MANAGE]],
  ]);
  config: HighlightPolicySettings = openPolicy();
  /** What each user's plan says about Highlights; a user not listed is ENABLED. */
  readonly planStates = new Map<string, FeatureAccessState>();
  /** Set to make the account service unreachable. */
  isAuthDown = false;
  app!: INestApplication;
  testing!: TestingModule;
  private base = '';
  private clipStore: ClipStorePort | null = null;
  private database: object | null = null;

  /**
   * `clipStore` replaces the in-memory clip store, to run the uploader against a real one.
   * `database` replaces the in-memory Prisma with a real client (the Postgres rehearsal); `db`
   * and the helpers that write to it are then unused.
   */
  static async start(
    clipStore: ClipStorePort | null = null,
    database: object | null = null,
  ): Promise<YoutubeHarness> {
    const harness = new YoutubeHarness();
    harness.clipStore = clipStore;
    harness.database = database;
    await harness.boot();
    return harness;
  }

  get port(): PublicationPort {
    return this.testing.get<PublicationPort>(HIGHLIGHT_PUBLICATION_PORT);
  }

  get uploader(): HighlightUploaderService {
    return this.testing.get(HighlightUploaderService);
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.google.stop();
    vi.unstubAllEnvs();
  }

  /** One uploader pass, waiting for the uploads it started. */
  async tick(now: Date = new Date()): Promise<number> {
    const started = await this.uploader.tick(now);
    await this.uploader.settle();
    return started;
  }

  async call(method: string, path: string, options: CallOptions = {}): Promise<CallResult> {
    const url = `${this.base}${path}`;
    assertSafeRequestUrl(url, declaredHost(this.base));
    const response = await fetch(url, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(options.user === undefined ? {} : { 'x-test-user': options.user }),
        ...options.headers,
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: (text === '' ? {} : JSON.parse(text)) as FakeRow,
      text,
    };
  }

  /** The admin enters the fake Google app. */
  async configureApp(enabled = true): Promise<CallResult> {
    return this.call('PUT', '/highlights/admin/youtube-app', {
      user: ADMIN,
      body: {
        clientId: CLIENT_ID,
        clientSecret: this.google.clientSecret,
        redirectUri: REDIRECT_URI,
        enabled,
      },
    });
  }

  /** A linked channel with a working refresh token. */
  linkChannel(userId: string, channelId = `UC-${userId}`, id = `acc-${userId}`): FakeRow {
    const refreshToken = `refresh-of-${id}`;
    this.google.grant(refreshToken, channelId);
    const sealer = this.testing.get(HighlightSecretSealerService);
    return this.db.highlightYoutubeAccount.add({
      id,
      userId,
      channelId,
      channelTitle: `Channel ${channelId}`,
      refreshTokenCipher: sealer.seal(refreshToken, highlightRefreshTokenAad(userId, channelId)),
      scopes: [],
      status: 'ACTIVE',
      consentVersion: 'highlight-youtube-consent-v1',
      consentedAt: new Date(),
      lastVerifiedAt: new Date(),
    });
  }

  /** A finished job of this user with `clips` ready portrait and landscape clips. */
  seedJob(
    userId: string,
    options: { id?: string; clips?: number; job?: FakeRow; bytes?: string } = {},
  ): { jobId: string; clipIds: string[] } {
    const jobId = options.id ?? `job-${userId}`;
    this.db.highlightJob.add({
      id: jobId,
      userId,
      status: 'COMPLETED',
      platform: 'TWITCH',
      watchUrl: 'https://www.twitch.tv/videos/1',
      sourceUrl: 'https://www.twitch.tv/videos/1',
      aspect: 'BOTH',
      visibility: 'PRIVATE',
      autoUpload: false,
      youtubeAccountId: null,
      publishDefaults: {
        madeForKids: false,
        paidPromotion: false,
        syntheticMedia: false,
        notifySubscribers: false,
      },
      ...options.job,
    });
    const clipIds: string[] = [];
    for (let index = 1; index <= (options.clips ?? 1); index += 1) {
      const clipId = `${jobId}-clip${String(index)}`;
      clipIds.push(clipId);
      this.db.highlightClip.add({
        id: clipId,
        jobId,
        rank: index,
        status: 'READY',
        title: `Title ${String(index)}`,
        description: 'What happened',
        tags: 'one,two words',
        language: 'en',
        explanation: cleanExplanation(),
      });
      for (const aspect of ['PORTRAIT', 'LANDSCAPE']) {
        const assetId = `${clipId}-${aspect}-asset`;
        const relativePath = `clips/${jobId}/${assetId}.mp4`;
        const bytes = Buffer.from(options.bytes ?? 'ABCDEFGHIJ');
        this.files.set(relativePath, bytes);
        this.db.highlightAsset.add({
          id: assetId,
          jobId,
          relativePath,
          bytes: BigInt(bytes.length),
        });
        this.db.highlightRendition.add({
          id: `${clipId}-${aspect}`,
          clipId,
          aspect,
          renderVersion: 1,
          status: 'READY',
          videoAssetId: assetId,
        });
      }
    }
    return { jobId, clipIds };
  }

  publishBody(accountId: string, overrides: Record<string, unknown> = {}): FakeRow {
    return {
      accountId,
      aspect: 'PORTRAIT',
      visibility: 'PRIVATE',
      madeForKids: false,
      paidPromotion: false,
      syntheticMedia: false,
      ...overrides,
    };
  }

  publish(userId: string, clipId: string, accountId: string, key = 'key-1'): Promise<CallResult> {
    return this.call('POST', `/highlights/clips/${clipId}/publications`, {
      user: userId,
      body: this.publishBody(accountId),
      headers: { 'idempotency-key': key },
    });
  }

  private async boot(): Promise<void> {
    stubYoutubeEnv();
    await this.google.start();
    const store = {
      openRange: async (path: string, range: { start: number; end: number | null }) => {
        const file = this.files.get(path);
        if (file === undefined) throw new Error('missing file');
        const end = range.end ?? file.length - 1;
        return {
          stream: Readable.from([file.subarray(range.start, end + 1)]),
          totalBytes: file.length,
          start: range.start,
          end,
        };
      },
    };
    const outside = [
      { provide: PrismaService, useValue: this.database ?? prismaDouble(this.db) },
      { provide: RabbitMQService, useValue: { publishConfirmed: this.published } },
      {
        provide: ENTITLEMENTS_ADAPTER,
        useValue: {
          getEntitlements: async (userId: string) => {
            if (this.isAuthDown) throw new Error('auth is down');
            return {
              isAdmin: false,
              permissions: this.permissions.get(userId) ?? [],
              plan: { slug: 'pro' },
              featureAccess: {
                HIGHLIGHTS: this.planStates.get(userId) ?? FeatureAccessState.ENABLED,
              },
            };
          },
        },
      },
      {
        provide: HIGHLIGHT_POLICY_PORT,
        useValue: {
          active: async () => ({ version: 1, config: this.config }),
          planPolicy: (config: HighlightPolicyConfig, slug: string | null) =>
            new Map(Object.entries(config.plans)).get(slug ?? '') ?? config.defaultPlan,
        },
      },
      { provide: HIGHLIGHT_RIGHTS_PORT, useValue: { hasAttestation: this.attested } },
      { provide: HIGHLIGHT_CLIP_STORE_PORT, useValue: this.clipStore ?? store },
      { provide: HIGHLIGHT_EVENT_PORT, useValue: { publish: this.frames } },
    ];

    @Global()
    @Module({ providers: outside, exports: outside.map((provider) => provider.provide) })
    class FakeOutsideModule {}

    this.testing = await Test.createTestingModule({
      imports: [FakeOutsideModule, HighlightYoutubeModule],
      providers: [{ provide: APP_GUARD, useClass: HeaderUserGuard }],
    })
      .overrideProvider(HIGHLIGHT_YOUTUBE_ENDPOINTS)
      .useValue(this.google.endpoints())
      .overrideProvider(HIGHLIGHT_YOUTUBE_TIMINGS)
      .useValue(TEST_TIMINGS)
      .compile();
    this.app = this.testing.createNestApplication({ logger: false });
    await this.app.listen(0, '127.0.0.1');
    this.base = await this.app.getUrl();
  }
}
