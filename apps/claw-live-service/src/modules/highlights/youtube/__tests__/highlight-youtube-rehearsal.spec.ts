// The launch rehearsal: the owner's whole journey against a fake Google, in order, through the real
// youtube module over HTTP. Admin keys, a user's sign-in, the sealed token, uploads that break and
// resume, the daily cap, a grant removed at Google, reconnect and disconnect.
//
// It runs on the in-memory database always, and on REAL Postgres (the locks, the conditional
// updates and the unique keys) when HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a THROWAWAY
// database with the live-service migrations applied. It deletes the YouTube rows there and refuses
// the app's own database. The fake Google exists only here: the product's addresses are constants.

import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';

import { Logger } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { decryptWithAad } from '@claw/shared-utilities';
import { EventPattern, HIGHLIGHT_YOUTUBE_CONSENT_VERSION } from '@claw/shared-types';

import { createPrismaDatabase, type PrismaDatabase } from '../../../../generated/prisma/client';
import type { HighlightClipCreateInput } from '../../../../generated/prisma';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import {
  HIGHLIGHT_DEFAULT_GOOGLE_ENDPOINTS,
  HIGHLIGHT_YOUTUBE_ENDPOINTS,
} from '../constants/highlight-youtube.constants';
import { HighlightYoutubeModule } from '../highlight-youtube.module';
import { HighlightQuotaReservation } from '../enums/highlight-quota-reservation.enum';
import { HighlightUploadQueueRepository } from '../repositories/highlight-upload-queue.repository';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import { HighlightYoutubeQuotaRepository } from '../repositories/highlight-youtube-quota.repository';
import { highlightRefreshTokenAad } from '../utilities/highlight-youtube-aad.utility';
import {
  ADMIN,
  ALICE,
  BOB,
  type CallResult,
  cleanExplanation,
  openPolicy,
  TEST_KEY,
  YoutubeHarness,
} from './support/youtube-harness';
import type { FakeRow } from '../../jobs/__tests__/fixtures/highlight-fake-table.fixture';

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
const CHANNEL = 'UC-rehearsal';
const FILE = 'ABCDEFGHIJ';

type Seeded = { jobId: string; clipIds: string[] };

/** The two databases the same journey runs on. */
type Backend = {
  name: string;
  skip: boolean;
  /** True when concurrent writes really interleave, so a lock can be proven. */
  isReal: boolean;
  client: () => object | null;
};

let prisma: PrismaDatabase | null = null;

const BACKENDS: Backend[] = [
  { name: 'the in-memory database', skip: false, isReal: false, client: () => null },
  { name: 'real Postgres', skip: OWNER_URL === '', isReal: true, client: () => prisma },
];

async function emptyYoutubeTables(client: PrismaDatabase): Promise<void> {
  const db = client.orm.public;
  await db.HighlightPublication.where((row) => row.id.isNotNull()).deleteAndCount();
  await db.HighlightYoutubeAccount.where((row) => row.id.isNotNull()).deleteAndCount();
  await db.HighlightOauthState.where((row) => row.id.isNotNull()).deleteAndCount();
  await db.HighlightYoutubeAppConfig.where((row) => row.id.isNotNull()).deleteAndCount();
  await db.HighlightYoutubeQuotaDay.where((row) => row.day.isNotNull()).deleteAndCount();
  await db.HighlightYoutubeUserQuotaDay.where((row) => row.day.isNotNull()).deleteAndCount();
  await db.HighlightJob.where((job) => job.userId.in([ALICE, BOB])).deleteAndCount();
}

/** A finished job with ready portrait clips, written the way the real database requires it. */
async function seedRealJob(
  client: PrismaDatabase,
  world: YoutubeHarness,
  userId: string,
  clips: number,
): Promise<Seeded> {
  const jobId = `job-${randomUUID()}`;
  await client.orm.public.HighlightJob.create({
    id: jobId,
    userId,
    planSlug: 'pro',
    status: 'COMPLETED',
    idempotencyKey: jobId,
    requestHash: 'hash',
    sourceUrl: 'https://www.twitch.tv/videos/1',
    sourceIdentity: jobId,
    platform: 'TWITCH',
    watchUrl: 'https://www.twitch.tv/videos/1',
    durationMs: 600_000,
    outputLanguage: 'en',
    aspect: 'PORTRAIT',
    clipCount: clips,
    clipMinMs: 15_000,
    clipMaxMs: 60_000,
    policyVersion: 1,
    estimateLowMicroUsd: 0n,
    estimateHighMicroUsd: 0n,
    approvedMaxMicroUsd: 0n,
  });
  const clipIds: string[] = [];
  for (let rank = 1; rank <= clips; rank += 1) {
    const clipId = `${jobId}-clip${String(rank)}`;
    clipIds.push(clipId);
    const candidate = await client.orm.public.HighlightCandidate.create({
      jobId,
      candidateKey: `c${String(rank)}`,
      startMs: 0,
      endMs: 20_000,
      category: 'FUNNY',
      reason: 'A clear moment',
    });
    const assetId = `${clipId}-asset`;
    const relativePath = `clips/${jobId}/${assetId}.mp4`;
    world.files.set(relativePath, Buffer.from(FILE));
    await client.orm.public.HighlightClip.create({
      id: clipId,
      jobId,
      rank,
      candidateId: candidate.id,
      startMs: 0,
      endMs: 20_000,
      category: 'FUNNY',
      status: 'READY',
      title: `Title ${String(rank)}`,
      description: 'What happened',
      tags: 'one,two words',
      language: 'en',
      explanation: cleanExplanation() as HighlightClipCreateInput['explanation'],
    });
    await client.orm.public.HighlightAsset.create({
      id: assetId,
      jobId,
      kind: 'CLIP_VIDEO',
      relativePath,
      bytes: BigInt(FILE.length),
      sha256: createHash('sha256').update(FILE).digest('hex'),
    });
    await client.orm.public.HighlightRendition.create({
      id: `${clipId}-PORTRAIT`,
      clipId,
      aspect: 'PORTRAIT',
      status: 'READY',
      videoAssetId: assetId,
    });
  }
  return { jobId, clipIds };
}

describe('the product can only talk to the real Google', () => {
  it('has Google as its only addresses, wired as a constant', () => {
    expect(HIGHLIGHT_DEFAULT_GOOGLE_ENDPOINTS).toEqual({
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      revokeUrl: 'https://oauth2.googleapis.com/revoke',
      tokenInfoUrl: 'https://oauth2.googleapis.com/tokeninfo',
      apiOrigin: 'https://www.googleapis.com',
      uploadOrigin: 'https://www.googleapis.com',
    });
    const providers = Reflect.getMetadata(
      MODULE_METADATA.PROVIDERS,
      HighlightYoutubeModule,
    ) as Array<{ provide?: unknown; useValue?: unknown }>;
    expect(
      providers.find((provider) => provider.provide === HIGHLIGHT_YOUTUBE_ENDPOINTS)?.useValue,
    ).toBe(HIGHLIGHT_DEFAULT_GOOGLE_ENDPOINTS);
  });
});

function rehearseOn(backend: Backend): void {
  describe.skipIf(backend.skip)(`YouTube launch rehearsal on ${backend.name}`, () => {
    let world: YoutubeHarness;
    const logged: string[] = [];

    beforeAll(async () => {
      if (!backend.isReal) return;
      expect(new URL(OWNER_URL).pathname).not.toBe('/claw_live');
      prisma = createPrismaDatabase(OWNER_URL);
    });

    afterAll(async () => {
      if (backend.isReal) await prisma?.close();
    });

    beforeEach(async () => {
      logged.length = 0;
      for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
        vi.spyOn(Logger.prototype, level).mockImplementation((...parts: unknown[]) => {
          logged.push(parts.map(String).join(' '));
        });
      }
      if (backend.isReal && prisma !== null) await emptyYoutubeTables(prisma);
      world = await YoutubeHarness.start(null, backend.client());
    });

    afterEach(async () => {
      vi.useRealTimers();
      await world.stop();
      vi.restoreAllMocks();
    });

    /** The tables, read the same way on both databases. */
    function tables(): PrismaDatabase['orm']['public'] {
      return ((backend.client() ?? prismaDouble(world.db)) as PrismaDatabase).orm.public;
    }

    async function accountCount(): Promise<number> {
      return (await tables().HighlightYoutubeAccount.aggregate((agg) => ({ total: agg.count() })))
        .total;
    }

    async function publications(): Promise<FakeRow[]> {
      const rows = await tables()
        .HighlightPublication.orderBy((publication) => publication.createdAt.asc())
        .all();
      return rows as unknown as FakeRow[];
    }

    async function publicationOf(clipId: string): Promise<FakeRow> {
      const found = (await publications()).find((row) => row['clipId'] === clipId);
      expect(found).toBeDefined();
      return found as FakeRow;
    }

    async function account(): Promise<FakeRow> {
      const [row] = await tables().HighlightYoutubeAccount.where({ userId: ALICE }).all();
      return row as unknown as FakeRow;
    }

    async function storedGrant(userId = ALICE): Promise<string> {
      const row = await account();
      return decryptWithAad(
        String(row['refreshTokenCipher']),
        TEST_KEY,
        highlightRefreshTokenAad(userId, CHANNEL),
      );
    }

    function seed(userId: string, clips: number): Promise<Seeded> {
      return backend.isReal && prisma !== null
        ? seedRealJob(prisma, world, userId, clips)
        : Promise.resolve(world.seedJob(userId, { clips, id: `job-${userId}`, bytes: FILE }));
    }

    /** "Connect YouTube": our start route, then Google's consent screen answering with a code. */
    async function consent(userId: string): Promise<{ code: string; state: string }> {
      const started = await world.call('POST', '/highlights/youtube/oauth/start', {
        user: userId,
        body: { consentVersion: HIGHLIGHT_YOUTUBE_CONSENT_VERSION },
      });
      expect(started.status).toBe(200);
      const url = new URL(String(started.body['authorizationUrl']));
      const code = `4/code-${randomUUID()}`;
      world.google.codes.set(code, {
        channelId: CHANNEL,
        channelTitle: 'Rehearsal channel',
        challenge: url.searchParams.get('code_challenge') ?? '',
      });
      return { code, state: url.searchParams.get('state') ?? '' };
    }

    function complete(userId: string, code: string, state: string): Promise<CallResult> {
      return world.call('POST', '/highlights/youtube/oauth/complete', {
        user: userId,
        body: { code, state },
      });
    }

    it('goes from no keys to a published video and back to nothing', async () => {
      world.config = openPolicy({ userDailyUploadCap: 2 });
      const secrets: string[] = [world.google.clientSecret];

      // 1. Before any key: present, waiting, and closed to a normal user.
      const empty = await world.call('GET', '/highlights/admin/youtube-app', { user: ADMIN });
      expect(empty.body).toMatchObject({ state: 'NOT_CONFIGURED' });
      for (const method of ['GET', 'PUT']) {
        const refused = await world.call(method, '/highlights/admin/youtube-app', {
          user: ALICE,
          ...(method === 'PUT'
            ? { body: { clientId: 'x', clientSecret: 'y', enabled: true } }
            : {}),
        });
        expect(refused.status).toBe(403);
      }

      // 2. The admin pastes the id and the secret.
      const saved = await world.configureApp();
      expect(saved.body).toMatchObject({ state: 'READY', missing: [] });
      expect(saved.text).not.toContain(world.google.clientSecret);
      const [app] = await tables().HighlightYoutubeAppConfig.all();
      expect(String(app?.clientSecretCipher)).not.toContain(world.google.clientSecret);

      // 3. The sign-in: another user cannot finish it, and ten tabs finish it once.
      const signIn = await consent(ALICE);
      secrets.push(signIn.code, signIn.state);
      expect((await complete(BOB, signIn.code, signIn.state)).body['errorCode']).toBe(
        'HIGHLIGHT_YOUTUBE_OAUTH_STATE_INVALID',
      );
      expect(world.google.calls('token')).toHaveLength(0);
      const tabs = await Promise.all(
        Array.from({ length: 10 }, () => complete(ALICE, signIn.code, signIn.state)),
      );
      expect(tabs.filter((tab) => tab.status === 200)).toHaveLength(1);
      expect(
        tabs.filter((tab) => tab.body['errorCode'] === 'HIGHLIGHT_YOUTUBE_OAUTH_STATE_INVALID'),
      ).toHaveLength(9);
      expect(world.google.calls('token')).toHaveLength(1);

      // 4. The stored token is sealed to this user and channel.
      const firstGrant = await storedGrant();
      secrets.push(firstGrant);
      expect(world.google.refreshTokens.has(firstGrant)).toBe(true);
      expect(String((await account())['refreshTokenCipher'])).not.toContain(firstGrant);
      await expect(storedGrant(BOB)).rejects.toThrow();

      // 5. Bob has nothing of Alice's: not the channel, not the clips.
      const accountId = String((await account())['id']);
      const alice = await seed(ALICE, 4);
      const bob = await seed(BOB, 1);
      const [first, second, third, fourth] = alice.clipIds as [string, string, string, string];
      const listed = await world.call('GET', '/highlights/youtube/accounts', { user: BOB });
      expect(listed.body['items']).toEqual([]);
      const removed = await world.call('DELETE', `/highlights/youtube/accounts/${accountId}`, {
        user: BOB,
      });
      expect(removed.status).toBe(404);
      expect((await world.publish(BOB, first, accountId, 'bob-1')).status).toBe(404);
      expect((await world.publish(BOB, bob.clipIds[0]!, accountId, 'bob-2')).body).toMatchObject({
        errorCode: 'HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND',
      });

      // 6. A double-clicked publish queues one private upload; Bob cannot touch it.
      const clicks = await Promise.all(
        Array.from({ length: 6 }, () => world.publish(ALICE, first, accountId, 'alice-1')),
      );
      expect(clicks.map((click) => click.status)).toEqual(Array.from({ length: 6 }, () => 201));
      expect(await publications()).toHaveLength(1);
      const queuedId = String((await publicationOf(first))['id']);
      for (const [action, body] of [
        ['cancel', {}],
        ['retry', {}],
        ['visibility', { visibility: 'PUBLIC' }],
      ] as const) {
        const answer = await world.call('POST', `/highlights/publications/${queuedId}/${action}`, {
          user: BOB,
          body,
        });
        expect(answer.status).toBe(404);
      }
      expect((await world.publish(ALICE, second, accountId, 'alice-2')).status).toBe(201);
      expect((await world.publish(ALICE, third, accountId, 'alice-3')).status).toBe(201);

      // 7. The upload: Google rotates the grant, drops a chunk, then rejects the access token.
      world.google.rotateRefreshTo = `rotated-${randomUUID()}`;
      secrets.push(world.google.rotateRefreshTo);
      const rotated = world.google.rotateRefreshTo;
      world.google.fault(
        'chunk',
        { status: 503, store: true },
        { status: 401, reason: 'authError' },
      );
      await expect(world.tick()).resolves.toBe(1);
      expect(world.google.uploadedBytes().toString()).toBe(FILE);
      expect(world.google.calls('init')).toHaveLength(1);
      expect(world.google.calls('query').length).toBeGreaterThan(0);
      for (const question of world.google.calls('query')) {
        expect(question.contentLength).toBe('0');
      }
      expect(await storedGrant()).toBe(rotated);
      expect(world.google.sessions[0]?.query.get('notifySubscribers')).toBe('false');
      expect(world.google.sessions[0]?.metadata).toMatchObject({
        status: {
          privacyStatus: 'private',
          selfDeclaredMadeForKids: false,
          containsSyntheticMedia: false,
        },
        paidProductPlacementDetails: { hasPaidProductPlacement: false },
      });
      expect(await publicationOf(first)).toMatchObject({
        status: 'PROCESSING',
        videoId: 'video-1',
        uploadSessionCipher: null,
        visibility: 'PRIVATE',
      });

      // 8. The user's daily cap holds the third until the Pacific day turns.
      await world.tick();
      await world.tick();
      expect(world.google.calls('init')).toHaveLength(2);
      const held = await publicationOf(third);
      expect(held).toMatchObject({
        status: 'WAITING_QUOTA',
        errorCode: 'HIGHLIGHT_YOUTUBE_DAILY_LIMIT',
      });
      const reset = held['nextAttemptAt'] as Date;
      expect(reset.getTime()).toBeGreaterThan(Date.now());
      world.google.videos.set('video-1', { uploadStatus: 'processed', privacyStatus: 'private' });
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(reset.getTime() + 1000));
      await world.tick();
      expect((await publicationOf(first))['status']).toBe('PUBLISHED');
      expect((await publicationOf(third))['status']).toBe('PROCESSING');
      expect(world.google.calls('init')).toHaveLength(3);

      // 9. The user removes the access at Google: the next upload waits for a new connection.
      // The admin raises the cap first: a call Google refused still counts against the day.
      world.config.userDailyUploadCap = 10;
      expect((await world.publish(ALICE, fourth, accountId, 'alice-4')).status).toBe(201);
      world.google.refreshTokens.clear();
      world.google.accessTokens.clear();
      await world.tick();
      await world.tick();
      expect((await account())['status']).toBe('REAUTH_REQUIRED');
      expect((await publicationOf(fourth))['errorCode']).toBe('HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED');
      expect(
        world.published.mock.calls.filter(
          ([pattern]) => pattern === EventPattern.USER_NOTIFICATION_REQUESTED,
        ),
      ).toHaveLength(1);

      // 10. Reconnecting releases it.
      const again = await consent(ALICE);
      secrets.push(again.code, again.state);
      expect((await complete(ALICE, again.code, again.state)).status).toBe(200);
      const newGrant = await storedGrant();
      secrets.push(newGrant);
      await world.tick();
      expect((await publicationOf(fourth))['status']).toBe('PROCESSING');

      // 11. Disconnect: the grant is revoked at Google and nothing of the channel stays.
      const gone = await world.call('DELETE', `/highlights/youtube/accounts/${accountId}`, {
        user: ALICE,
      });
      expect(gone.status).toBe(204);
      expect(world.google.revoked.at(-1)).toBe(newGrant);
      await expect(accountCount()).resolves.toBe(0);
      await expect(publications()).resolves.toEqual([]);

      // Nothing secret reached a log line.
      secrets.push(
        ...world.google.accessTokens.keys(),
        ...world.google.sessions.map((session) => session.id),
      );
      const log = logged.join('\n');
      expect(logged.length).toBeGreaterThan(0);
      for (const secret of secrets) expect(log).not.toContain(secret);
    }, 60_000);

    it('lets one of two users take a channel, and revokes nothing', async () => {
      await world.configureApp();
      const alice = await consent(ALICE);
      const bob = await consent(BOB);

      const answers = await Promise.all([
        complete(ALICE, alice.code, alice.state),
        complete(BOB, bob.code, bob.state),
      ]);

      expect(answers.map((answer) => answer.status).filter((code) => code === 200)).toHaveLength(1);
      expect(answers.map((answer) => answer.body['errorCode'])).toContain(
        'HIGHLIGHT_YOUTUBE_CHANNEL_TAKEN',
      );
      expect(world.google.revoked).toEqual([]);
      await expect(accountCount()).resolves.toBe(1);
    }, 60_000);

    it('never passes a daily cap when many uploads reserve at once', async () => {
      const quota = world.testing.get(HighlightYoutubeQuotaRepository);
      const users = ['u1', 'u2', 'u3', 'u4'];

      const results = await Promise.all(
        Array.from({ length: 40 }, (_unused, index) =>
          quota.reserve({
            userId: users[index % users.length]!,
            day: '2026-11-30',
            projectCap: 7,
            userCap: 2,
          }),
        ),
      );

      expect(
        results.filter((result) => result === HighlightQuotaReservation.RESERVED),
      ).toHaveLength(7);
      const [project] = await tables().HighlightYoutubeQuotaDay.all();
      expect(project?.insertCount).toBe(7);
      const perUser = await tables().HighlightYoutubeUserQuotaDay.all();
      expect(perUser.reduce((total, row) => total + row.insertCount, 0)).toBe(7);
      expect(Math.max(...perUser.map((row) => row.insertCount))).toBeLessThanOrEqual(2);
    }, 60_000);

    // Only a real database interleaves these: they prove the advisory lock and the compare-and-set.
    it.skipIf(!backend.isReal)(
      'claims two uploads at most, one per channel, and one token refresh',
      async () => {
        await world.configureApp();
        const alice = await seed(ALICE, 6);
        const channels = ['UC-a', 'UC-b', 'UC-c'];
        const accounts = await Promise.all(
          channels.map((channelId) =>
            tables().HighlightYoutubeAccount.create({
              userId: ALICE,
              channelId,
              channelTitle: channelId,
              refreshTokenCipher: 'unused',
              scopes: [],
            }),
          ),
        );
        await tables().HighlightPublication.createAndCount(
          alice.clipIds.map((clipId, index) => ({
            jobId: alice.jobId,
            clipId,
            renditionId: `${clipId}-PORTRAIT`,
            accountId: accounts[index % accounts.length]!.id,
            userId: ALICE,
            idempotencyKey: `claim-${String(index)}`,
            title: 't',
            description: 'd',
            tags: 'a',
            language: 'en',
            visibility: 'PRIVATE',
            madeForKids: false,
            paidPromotion: false,
            syntheticMedia: false,
          })),
        );
        const queue = world.testing.get(HighlightUploadQueueRepository);
        const now = new Date();
        const candidates = await queue.listClaimable(now);

        const claims = await Promise.all(
          candidates.map((candidate) => queue.claim({ candidate, owner: randomUUID(), now })),
        );

        expect(claims.filter(Boolean)).toHaveLength(2);
        const running = await tables().HighlightPublication.where({ status: 'UPLOADING' }).all();
        expect(new Set(running.map((row) => row.accountId)).size).toBe(2);

        const repository = world.testing.get(HighlightYoutubeAccountRepository);
        const leases = await Promise.all(
          Array.from({ length: 10 }, () =>
            repository.claimRefresh(accounts[0]!.id, 0, now, new Date(now.getTime() + 30_000)),
          ),
        );
        expect(leases.filter(Boolean)).toHaveLength(1);
      },
      60_000,
    );
  });
}

for (const backend of BACKENDS) rehearseOn(backend);
