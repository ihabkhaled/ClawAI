/* eslint-disable security/detect-non-literal-fs-filename -- a temp dir created by the spec itself */
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { Global, type INestApplication, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import {
  FeatureAccessState,
  HIGHLIGHT_TIKTOK_CONSENT_VERSION,
  type HighlightPolicyConfig,
  type HighlightPolicySettings,
  Permission,
} from '@claw/shared-types';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import {
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_RIGHTS_PORT,
} from '../../../contracts/constants/highlight-tokens.constants';
import { HIGHLIGHT_CLIP_STORE_ROOT } from '../../../delivery/constants/highlight-delivery.constants';
import { HighlightDeliveryModule } from '../../../delivery/highlight-delivery.module';
import { HighlightSecretSealerService } from '../../../shared/services/highlight-secret-sealer.service';
import { HIGHLIGHT_YOUTUBE_TIMINGS } from '../../../youtube/constants/highlight-youtube.constants';
import { HighlightYoutubeModule } from '../../../youtube/highlight-youtube.module';
import {
  ADMIN,
  ALICE,
  BOB,
  type CallOptions,
  type CallResult,
  HeaderUserGuard,
  HOSTNAME,
  openPolicy,
  stubYoutubeEnv,
  TEST_TIMINGS,
} from '../../../youtube/__tests__/support/youtube-harness';
import { FakeYoutubeDb } from '../../../youtube/__tests__/support/fake-youtube-db';
import type { FakeRow } from '../../../jobs/__tests__/fixtures/highlight-fake-table.fixture';
import {
  HIGHLIGHT_TIKTOK_ENDPOINTS,
  HIGHLIGHT_TIKTOK_TIMINGS,
} from '../../constants/highlight-tiktok.constants';
import { HighlightTiktokModule } from '../../highlight-tiktok.module';
import { HighlightTiktokPublisherService } from '../../services/highlight-tiktok-publisher.service';
import { highlightTiktokTokenAad } from '../../utilities/highlight-tiktok-aad.utility';
import { FakeTiktok } from './fake-tiktok';

export { ADMIN, ALICE, BOB, HOSTNAME };

export const CLIENT_KEY = 'awfakeclientkey';
export const TIKTOK_REDIRECT_URI = `https://${HOSTNAME}/highlights/tiktok/callback`;

/**
 * The real TikTok, YouTube and delivery modules over HTTP against the fake TikTok, with a real clip
 * volume in a temp directory. Faked: the database, RabbitMQ, entitlements and the other ports.
 */
export class TiktokHarness {
  readonly db = new FakeYoutubeDb();
  readonly tiktok = new FakeTiktok();
  readonly attested = vi.fn(async (_userId: string, _jobId: string) => true);
  readonly planStates = new Map<string, FeatureAccessState>();
  config: HighlightPolicySettings = openPolicy();
  app!: INestApplication;
  testing!: TestingModule;
  root = '';
  private base = '';

  static async start(): Promise<TiktokHarness> {
    const harness = new TiktokHarness();
    await harness.boot();
    return harness;
  }

  get publisher(): HighlightTiktokPublisherService {
    return this.testing.get(HighlightTiktokPublisherService);
  }

  async stop(): Promise<void> {
    await this.app.close();
    await this.tiktok.stop();
    await rm(this.root, { recursive: true, force: true });
    vi.unstubAllEnvs();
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
    const isJson = response.headers.get('content-type')?.includes('application/json') ?? false;
    return {
      status: response.status,
      body: (isJson && text !== '' ? JSON.parse(text) : {}) as FakeRow,
      text,
    };
  }

  /** What TikTok does with the address it was given: a plain GET with no sign-in. */
  pull(videoUrl: string, headers: Record<string, string> = {}): Promise<CallResult> {
    return this.call('GET', videoUrl.replace(`https://${HOSTNAME}/api/v1`, ''), { headers });
  }

  configureApp(overrides: Record<string, unknown> = {}): Promise<CallResult> {
    return this.call('PUT', '/highlights/admin/tiktok-app', {
      user: ADMIN,
      body: {
        clientKey: CLIENT_KEY,
        clientSecret: this.tiktok.clientSecret,
        enabled: true,
        audited: true,
        ...overrides,
      },
    });
  }

  linkAccount(userId: string, openId = `open-${userId}`, id = `tt-${userId}`): FakeRow {
    const refreshToken = `seed-refresh-${id}`;
    this.tiktok.refreshTokens.set(refreshToken, openId);
    const sealer = this.testing.get(HighlightSecretSealerService);
    return this.db.highlightTiktokAccount.add({
      id,
      userId,
      openId,
      nickname: `Nick ${userId}`,
      refreshTokenCipher: sealer.seal(refreshToken, highlightTiktokTokenAad(userId, openId)),
    });
  }

  /** A finished job of this user with `clips` ready portrait clips of 30 seconds, on disk. */
  async seedJob(
    userId: string,
    options: { id?: string; clips?: number; job?: FakeRow; bytes?: string } = {},
  ): Promise<{ jobId: string; clipIds: string[] }> {
    const jobId = options.id ?? `job-${userId}`;
    this.db.highlightJob.add({
      id: jobId,
      userId,
      status: 'COMPLETED',
      platform: 'TWITCH',
      watchUrl: 'https://www.twitch.tv/videos/1',
      sourceUrl: 'https://www.twitch.tv/videos/1',
      sourceChannelId: null,
      clipsExpireAt: new Date(Date.now() + 4 * 3_600_000),
      resultsWipedAt: null,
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
        startMs: 0,
        endMs: 30_000,
        title: `Title ${String(index)}`,
        description: 'What happened',
        tags: 'one,two',
        language: 'en',
      });
      const assetId = `${clipId}-asset`;
      const relativePath = `clips/${jobId}/${assetId}.mp4`;
      const bytes = Buffer.from(options.bytes ?? 'ABCDEFGHIJ');
      await mkdir(dirname(join(this.root, relativePath)), { recursive: true });
      await writeFile(join(this.root, relativePath), bytes);
      this.db.highlightAsset.add({
        id: assetId,
        jobId,
        kind: 'CLIP_VIDEO',
        relativePath,
        bytes: BigInt(bytes.length),
      });
      this.db.highlightRendition.add({
        id: `${clipId}-PORTRAIT`,
        clipId,
        aspect: 'PORTRAIT',
        renderVersion: 1,
        status: 'READY',
        videoAssetId: assetId,
        thumbnailAssetId: null,
        captionsAssetId: null,
      });
    }
    return { jobId, clipIds };
  }

  async files(directory: string): Promise<string[]> {
    return readdir(join(this.root, directory)).catch(() => []);
  }

  postsBody(
    accountId: string,
    clipIds: readonly string[],
    overrides: Record<string, unknown> = {},
  ): FakeRow {
    return {
      accountId,
      aspect: 'PORTRAIT',
      clips: clipIds.map((clipId) => ({ clipId, title: `Caption ${clipId}` })),
      schedule: { startAt: new Date().toISOString(), gapMinutes: 30 },
      privacyLevel: 'PUBLIC_TO_EVERYONE',
      allowComment: false,
      allowDuet: false,
      allowStitch: false,
      commercialDisclosure: false,
      yourBrand: false,
      brandedContent: false,
      consentVersion: HIGHLIGHT_TIKTOK_CONSENT_VERSION,
      consentAccepted: true,
      ...overrides,
    };
  }

  create(userId: string, jobId: string, body: FakeRow, key = 'key-1'): Promise<CallResult> {
    return this.call('POST', `/highlights/jobs/${jobId}/tiktok/posts`, {
      user: userId,
      body,
      headers: { 'idempotency-key': key },
    });
  }

  private async boot(): Promise<void> {
    stubYoutubeEnv();
    await this.tiktok.start();
    this.root = await mkdtemp(join(tmpdir(), 'highlight-tiktok-'));
    const outside = [
      { provide: PrismaService, useValue: prismaDouble(this.db) },
      { provide: RabbitMQService, useValue: { publishConfirmed: async () => {} } },
      {
        provide: ENTITLEMENTS_ADAPTER,
        useValue: {
          getEntitlements: async (userId: string) => ({
            isAdmin: false,
            permissions: [
              Permission.HIGHLIGHTS_USE,
              ...(userId === ADMIN ? [Permission.ADMIN_HIGHLIGHTS_MANAGE] : []),
            ],
            plan: { slug: 'pro' },
            featureAccess: {
              HIGHLIGHTS: this.planStates.get(userId) ?? FeatureAccessState.ENABLED,
            },
          }),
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
    ];

    @Global()
    @Module({ providers: outside, exports: outside.map((provider) => provider.provide) })
    class FakeOutsideModule {}

    this.testing = await Test.createTestingModule({
      imports: [
        FakeOutsideModule,
        HighlightDeliveryModule,
        HighlightYoutubeModule,
        HighlightTiktokModule,
      ],
      providers: [{ provide: APP_GUARD, useClass: HeaderUserGuard }],
    })
      .overrideProvider(HIGHLIGHT_CLIP_STORE_ROOT)
      .useValue(this.root)
      .overrideProvider(HIGHLIGHT_YOUTUBE_TIMINGS)
      .useValue(TEST_TIMINGS)
      .overrideProvider(HIGHLIGHT_TIKTOK_ENDPOINTS)
      .useValue(this.tiktok.endpoints())
      .overrideProvider(HIGHLIGHT_TIKTOK_TIMINGS)
      .useValue({
        tickMs: 3_600_000,
        requestTimeoutMs: 5000,
        statusPollMs: 30_000,
        refreshWaitMs: 2,
      })
      .compile();
    this.app = this.testing.createNestApplication({ logger: false });
    await this.app.listen(0, '127.0.0.1');
    this.base = await this.app.getUrl();
  }
}
