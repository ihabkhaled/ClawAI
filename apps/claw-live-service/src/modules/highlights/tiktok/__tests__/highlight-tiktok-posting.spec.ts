// Sending: never twice, never in a burst, the pull address, and the life of the held file.

import { HighlightTiktokClient } from '../clients/highlight-tiktok.client';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import { HighlightTiktokTokenService } from '../services/highlight-tiktok-token.service';
import { ALICE, TiktokHarness } from './support/tiktok-harness';

const MINUTE = 60_000;
const later = (minutes: number): Date => new Date(Date.now() + minutes * MINUTE);

let h: TiktokHarness;

beforeEach(async () => {
  h = await TiktokHarness.start();
});

afterEach(async () => {
  await h.stop();
});

async function queued(
  clips = 1,
  overrides: Record<string, unknown> = {},
): Promise<{ accountId: string; jobId: string; clipIds: string[] }> {
  await h.configureApp();
  const account = h.linkAccount(ALICE);
  const job = await h.seedJob(ALICE, { clips });
  const accountId = account['id'] as string;
  const made = await h.create(ALICE, job.jobId, h.postsBody(accountId, job.clipIds, overrides));
  expect(made.status).toBe(201);
  return { accountId, ...job };
}

const rows = (): Record<string, unknown>[] => h.db.highlightTiktokPost.rows;
const statusOf = (index = 0): unknown => rows()[index]?.['status'];
const videoUrl = (index = 0): string => h.tiktok.inits[index]?.sourceInfo['video_url'] as string;

describe('posting', () => {
  it('sends a due post once, with what the user chose, for TikTok to pull', async () => {
    await queued(1, { allowComment: true });

    expect(await h.publisher.tick()).toBe(1);
    await h.publisher.tick();

    expect(h.tiktok.count('init')).toBe(1);
    expect(h.tiktok.inits[0]?.postInfo).toEqual({
      title: 'Caption job-user-alice-clip1',
      privacy_level: 'PUBLIC_TO_EVERYONE',
      disable_comment: false,
      disable_duet: true,
      disable_stitch: true,
      brand_content_toggle: false,
      brand_organic_toggle: false,
    });
    expect(h.tiktok.inits[0]?.sourceInfo).toMatchObject({ source: 'PULL_FROM_URL' });
    expect(videoUrl()).toMatch(/^https:\/\/claw\.test\/api\/v1\/highlights\/media\/tt\./u);
    expect(statusOf()).toBe('PROCESSING');
  });

  it('serves the held bytes at that address, whole and by range, and nowhere else', async () => {
    await queued();
    await h.publisher.tick();

    const whole = await h.pull(videoUrl());
    const part = await h.pull(videoUrl(), { range: 'bytes=2-4' });
    const forged = await h.pull(`${videoUrl().slice(0, -3)}AAA`);

    expect([whole.status, whole.text]).toEqual([200, 'ABCDEFGHIJ']);
    expect([part.status, part.text]).toEqual([206, 'CDE']);
    expect(forged.status).toBe(403);
  });

  it('deletes the held file and the clip files once TikTok published it', async () => {
    await queued();
    await h.publisher.tick();
    const address = videoUrl();
    h.tiktok.statuses.set(`pub-${h.tiktok.inits[0]?.publishId.split('-')[1] ?? ''}`, {
      status: 'PUBLISH_COMPLETE',
      postId: 77,
    });

    await h.publisher.tick(later(1));

    expect(rows()[0]).toMatchObject({ status: 'PUBLISHED', postId: '77' });
    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
    expect(await h.files('clips/job-user-alice')).toEqual([]);
    expect(h.db.highlightClip.rows[0]?.['status']).toBe('EXPIRED');
    expect((await h.pull(address)).status).not.toBe(200);
  });

  it('still posts after the job results were wiped', async () => {
    const { jobId } = await queued(1, {
      schedule: { startAt: later(40).toISOString(), gapMinutes: 30 },
    });
    // What the result wipe does: the clip files and the job folder go.
    const { rm } = await import('node:fs/promises');
    await rm(`${h.root}/clips/${jobId}`, { recursive: true, force: true });

    await h.publisher.tick(later(41));
    const pulled = await h.pull(videoUrl());

    expect(pulled.text).toBe('ABCDEFGHIJ');
  });
});

describe('never twice', () => {
  it.each([
    ['the connection dropped', { status: 0 }],
    ['TikTok failed', { status: 500 }],
    ['the answer is unreadable', { status: 200, body: '<html>' }],
  ])('keeps the outcome unknown when %s, and never sends again', async (_name, fault) => {
    await queued();
    h.tiktok.fault('init', fault);

    await h.publisher.tick();
    await h.publisher.tick(later(10));
    await h.publisher.tick(later(600));

    expect(h.tiktok.count('init')).toBe(1);
    expect(rows()[0]).toMatchObject({
      status: 'OUTCOME_UNKNOWN',
      errorCode: 'HIGHLIGHT_TIKTOK_OUTCOME_UNKNOWN',
    });
  });

  it('treats a holder that died after the call started as unknown', async () => {
    await queued();
    Object.assign(rows()[0] ?? {}, {
      status: 'POSTING',
      initStartedAt: new Date(),
      leaseOwner: 'dead',
      leaseExpiresAt: later(-1),
    });

    await h.publisher.tick();

    expect(statusOf()).toBe('OUTCOME_UNKNOWN');
    expect(h.tiktok.count('init')).toBe(0);
  });

  it('sends again only after a definite refusal, after a wait', async () => {
    await queued();
    h.tiktok.fault('init', { status: 429, code: 'rate_limit_exceeded' });

    await h.publisher.tick();
    await h.publisher.tick(later(1));
    expect(h.tiktok.count('init')).toBe(1);
    await h.publisher.tick(later(6));

    expect(h.tiktok.count('init')).toBe(2);
    expect(statusOf()).toBe('PROCESSING');
  });

  it('fails for good on a refusal that a retry cannot fix, and frees the file', async () => {
    await queued();
    h.tiktok.fault('init', { status: 403, code: 'spam_risk_user_banned_from_posting' });

    await h.publisher.tick();
    await h.publisher.tick(later(60));

    expect(rows()[0]).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_TIKTOK_POST_FAILED',
      failReason: 'spam_risk_user_banned_from_posting',
    });
    expect(h.tiktok.count('init')).toBe(1);
    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
    expect(await h.files('clips/job-user-alice')).toHaveLength(1);
  });

  it('turns the audited switch off when TikTok says the app is not audited, and says so plainly', async () => {
    await queued();
    h.tiktok.fault('init', {
      status: 403,
      code: 'unaudited_client_can_only_post_to_private_accounts',
    });

    await h.publisher.tick();
    await h.publisher.tick(later(60));

    expect(rows()[0]).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY',
      failReason: 'unaudited_client_can_only_post_to_private_accounts',
    });
    expect(h.tiktok.count('init')).toBe(1);
    expect(h.db.highlightTiktokAppConfig.rows[0]).toMatchObject({ audited: false });
    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
  });

  it('after that, a public post is refused at the door and a private one still goes', async () => {
    const { accountId, jobId, clipIds } = await queued();
    h.tiktok.fault('init', {
      status: 403,
      code: 'unaudited_client_can_only_post_to_private_accounts',
    });
    await h.publisher.tick();

    const open = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds), 'key-2');
    const own = await h.create(
      ALICE,
      jobId,
      h.postsBody(accountId, clipIds, { privacyLevel: 'SELF_ONLY' }),
      'key-3',
    );

    expect(open.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY');
    expect(own.status).toBe(201);
  });

  it('fails a public post that was queued before the switch went off, without asking TikTok', async () => {
    await queued();
    Object.assign(h.db.highlightTiktokAppConfig.rows[0] ?? {}, { audited: false });

    await h.publisher.tick();

    expect(rows()[0]).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY',
    });
    expect(h.tiktok.count('init')).toBe(0);
  });

  it('gives up a post whose file was never held, so the clip can be queued again', async () => {
    await queued();
    Object.assign(rows()[0] ?? {}, { heldAt: null, createdAt: later(-10) });

    await h.publisher.tick();

    expect(rows()[0]).toMatchObject({ status: 'FAILED', activeKey: null });
    expect(h.tiktok.count('init')).toBe(0);
  });

  it.each(['cancel', 'disconnect'])(
    'never sends a post stopped by a %s while the sender was preparing it',
    async (way) => {
      const { accountId } = await queued();
      const id = rows()[0]?.['id'] as string;
      const client = h.testing.get(HighlightTiktokClient);
      const ask = client.creatorInfo.bind(client);
      vi.spyOn(client, 'creatorInfo').mockImplementationOnce(async (accessToken) => {
        const creator = await ask(accessToken);
        await (way === 'cancel'
          ? h.call('POST', `/highlights/tiktok/posts/${id}/cancel`, { user: ALICE })
          : h.call('DELETE', `/highlights/tiktok/accounts/${accountId}`, { user: ALICE }));
        return creator;
      });

      expect(await h.publisher.tick()).toBe(0);

      expect(statusOf()).toBe('CANCELLED');
      expect(h.tiktok.count('init')).toBe(0);
    },
  );

  it('two replicas ticking at once send one post', async () => {
    await queued();

    await Promise.all([h.publisher.tick(), h.publisher.tick()]);

    expect(h.tiktok.count('init')).toBe(1);
  });

  it('checks the creator again at post time', async () => {
    await queued();
    h.tiktok.creator.privacy_level_options = ['SELF_ONLY'];

    await h.publisher.tick();

    expect(rows()[0]).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_TIKTOK_PRIVACY_NOT_ALLOWED',
    });
    expect(h.tiktok.count('init')).toBe(0);
  });

  it('does not post for a user who lost access meanwhile', async () => {
    await queued();
    const { FeatureAccessState } = await import('@claw/shared-types');
    h.planStates.set(ALICE, FeatureAccessState.LOCKED);

    await h.publisher.tick();

    expect(statusOf()).toBe('FAILED');
    expect(h.tiktok.count('init')).toBe(0);
  });
});

describe('after an outage', () => {
  it('posts one, and moves the rest of the backlog later at the same pace', async () => {
    await queued(4);
    const back = later(600);

    await h.publisher.tick(back);
    await h.publisher.tick(new Date(back.getTime() + 2 * MINUTE));

    expect(h.tiktok.count('init')).toBe(1);
    const moved = rows()
      .slice(1)
      .map((row) => Math.round(((row['publishAt'] as Date).getTime() - back.getTime()) / MINUTE));
    expect(moved).toEqual([30, 60, 90]);
  });

  it('gives a post up once it has been held too long', async () => {
    await queued();

    await h.publisher.tick(later(97 * 60));

    expect(rows()[0]).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_TIKTOK_HOLD_EXPIRED',
    });
    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
    expect(h.tiktok.count('init')).toBe(0);
  });
});

describe('a server that lost its encryption key', () => {
  it('still gives a held file up after the longest hold', async () => {
    await queued();
    const sealer = h.testing.get(HighlightSecretSealerService);
    vi.spyOn(sealer, 'isReady').mockReturnValue(false);

    await h.publisher.tick(later(97 * 60));

    expect(rows()[0]).toMatchObject({ errorCode: 'HIGHLIGHT_TIKTOK_HOLD_EXPIRED' });
    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
  });
});

describe('what TikTok says about a post', () => {
  it('sends again after a failed download, and gives up after the last attempt', async () => {
    await queued();
    h.config = { ...h.config, tiktokMaxPostAttempts: 2 };
    const fail = async (minutes: number): Promise<void> => {
      h.tiktok.statuses.set(h.tiktok.inits.at(-1)?.publishId ?? '', {
        status: 'FAILED',
        failReason: 'video_pull_failed',
      });
      await h.publisher.tick(later(minutes));
    };

    await h.publisher.tick();
    await fail(1);
    expect(statusOf()).toBe('QUEUED');
    await h.publisher.tick(later(7));
    await fail(9);

    expect(h.tiktok.count('init')).toBe(2);
    expect(rows()[0]).toMatchObject({ status: 'FAILED', failReason: 'video_pull_failed' });
  });
});

describe('the token', () => {
  it('stores the new refresh token of every refresh and refreshes one at a time', async () => {
    const { accountId } = await queued();
    const path = `/highlights/tiktok/accounts/${accountId}/creator-info`;
    const tokens = h.testing.get(HighlightTiktokTokenService);

    await Promise.all([h.call('GET', path, { user: ALICE }), h.call('GET', path, { user: ALICE })]);
    const used = h.tiktok.refreshes.length;
    // What a restart does: only the stored refresh token is left.
    tokens.forget(accountId);
    const again = await h.call('GET', path, { user: ALICE });

    expect(again.status).toBe(200);
    expect(new Set(h.tiktok.refreshes).size).toBe(h.tiktok.refreshes.length);
    expect(h.tiktok.refreshes.length).toBeGreaterThan(used);
  });
});

describe('cancel, delete and disconnect', () => {
  it('cancels a waiting post, frees its file and closes the gap', async () => {
    await queued(3, { schedule: { startAt: later(5).toISOString(), gapMinutes: 50 } });
    const id = rows()[1]?.['id'] as string;

    const answer = await h.call('POST', `/highlights/tiktok/posts/${id}/cancel`, { user: ALICE });

    expect(answer.body['status']).toBe('CANCELLED');
    expect(await h.files('clips/.tiktok-holds')).toHaveLength(2);
    const [first, , third] = rows().map((row) => (row['publishAt'] as Date).getTime());
    expect((third ?? 0) - (first ?? 0)).toBeLessThanOrEqual(60 * MINUTE);
  });

  it('cannot cancel a post already on its way', async () => {
    await queued();
    await h.publisher.tick();

    const id = rows()[0]?.['id'] as string;
    const answer = await h.call('POST', `/highlights/tiktok/posts/${id}/cancel`, { user: ALICE });

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_INVALID_STATE');
  });

  it('drops the posts of a deleted clip and the files of a deleted job', async () => {
    await queued(2, { schedule: { startAt: later(30).toISOString(), gapMinutes: 30 } });
    Object.assign(h.db.highlightClip.rows[0] ?? {}, { status: 'DELETED' });

    await h.publisher.tick();
    expect(statusOf(0)).toBe('CANCELLED');
    expect(await h.files('clips/.tiktok-holds')).toHaveLength(1);
    // Deleting the job cascades to its posts.
    await h.db.highlightTiktokPost.deleteMany();
    await h.publisher.tick();

    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
    expect(h.tiktok.count('init')).toBe(0);
  });

  it('disconnecting cancels the queue, revokes the grant and deletes the files', async () => {
    const { accountId } = await queued(2, {
      schedule: { startAt: later(30).toISOString(), gapMinutes: 30 },
    });

    const answer = await h.call('DELETE', `/highlights/tiktok/accounts/${accountId}`, {
      user: ALICE,
    });

    expect(answer.status).toBe(204);
    expect(rows().map((row) => row['status'])).toEqual(['CANCELLED', 'CANCELLED']);
    expect(h.tiktok.revoked).toHaveLength(1);
    expect(h.db.highlightTiktokAccount.rows).toEqual([]);
    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
  });
});
