// What may be queued for TikTok: the gate, ownership, TikTok's audit rules and the 60-minute gap.

import { ALICE, BOB, TIKTOK_REDIRECT_URI, TiktokHarness } from './support/tiktok-harness';

const MINUTE = 60_000;
const inMinutes = (value: number): string => new Date(Date.now() + value * MINUTE).toISOString();

let h: TiktokHarness;

beforeEach(async () => {
  h = await TiktokHarness.start();
});

afterEach(async () => {
  await h.stop();
});

async function ready(clips = 1): Promise<{ accountId: string; jobId: string; clipIds: string[] }> {
  await h.configureApp();
  const account = h.linkAccount(ALICE);
  const job = await h.seedJob(ALICE, { clips });
  return { accountId: account['id'] as string, ...job };
}

describe('off by default', () => {
  it('refuses every way in while no app is configured', async () => {
    const job = await h.seedJob(ALICE);

    const start = await h.call('POST', '/highlights/tiktok/oauth/start', { user: ALICE });
    const create = await h.create(ALICE, job.jobId, h.postsBody('tt-x', job.clipIds));
    const list = await h.call('GET', '/highlights/tiktok/accounts', { user: ALICE });

    expect(start.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_NOT_CONFIGURED');
    expect(create.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_NOT_CONFIGURED');
    expect(list.body).toEqual({ availability: 'NOT_CONFIGURED', items: [] });
    expect(h.tiktok.calls).toEqual([]);
  });

  it('keeps an app switched off closed, and the kill switch closes it too', async () => {
    const { accountId, jobId, clipIds } = await ready();
    await h.configureApp({ enabled: false });

    const off = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds));
    await h.configureApp({ enabled: true });
    h.config = { ...h.config, killSwitch: true };
    const killed = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds));

    expect(off.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_DISABLED');
    expect(killed.status).toBe(403);
    expect(h.db.highlightTiktokPost.rows).toEqual([]);
  });

  it('never returns or stores the client secret in the clear', async () => {
    const saved = await h.configureApp();

    expect(saved.body['redirectUri']).toBe(TIKTOK_REDIRECT_URI);
    expect(saved.body['pullUrlPrefix']).toBe('https://claw.test/api/v1/highlights/media/');
    expect(saved.text).not.toContain(h.tiktok.clientSecret);
    expect(JSON.stringify(h.db.highlightTiktokAppConfig.rows)).not.toContain(h.tiktok.clientSecret);
    const forbidden = await h.call('GET', '/highlights/admin/tiktok-app', { user: ALICE });
    expect(forbidden.status).toBe(403);
  });
});

describe('connecting an account', () => {
  async function connect(userId: string, openId: string): Promise<{ state: string; code: string }> {
    const start = await h.call('POST', '/highlights/tiktok/oauth/start', { user: userId });
    const url = new URL(start.body['authorizationUrl'] as string);
    expect(url.origin).toBe('https://www.tiktok.com');
    expect(url.searchParams.get('scope')).toBe('user.info.basic,video.publish');
    expect(url.searchParams.get('redirect_uri')).toBe(TIKTOK_REDIRECT_URI);
    const code = `code-${userId}-${openId}`;
    h.tiktok.codes.set(code, { openId });
    return { state: url.searchParams.get('state') ?? '', code };
  }

  it('links the account with its token sealed, and spends the state once', async () => {
    await h.configureApp();
    const body = await connect(ALICE, 'open-1');

    const stolen = await h.call('POST', '/highlights/tiktok/oauth/complete', { user: BOB, body });
    const done = await h.call('POST', '/highlights/tiktok/oauth/complete', { user: ALICE, body });
    const again = await h.call('POST', '/highlights/tiktok/oauth/complete', { user: ALICE, body });

    expect(stolen.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_OAUTH_STATE_INVALID');
    expect(done.body).toMatchObject({ nickname: 'Alice on TikTok', status: 'ACTIVE' });
    expect(again.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_OAUTH_STATE_INVALID');
    expect(JSON.stringify(h.db.highlightTiktokAccount.rows)).not.toContain('"refresh-');
  });

  it('refuses a TikTok account another user already connected', async () => {
    await h.configureApp();
    h.linkAccount(ALICE, 'open-shared');
    const body = await connect(BOB, 'open-shared');

    const answer = await h.call('POST', '/highlights/tiktok/oauth/complete', { user: BOB, body });

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_ACCOUNT_TAKEN');
  });

  it('refuses a grant without video.publish', async () => {
    await h.configureApp();
    const body = await connect(ALICE, 'open-1');
    h.tiktok.codes.set(body.code, { openId: 'open-1', scope: 'user.info.basic' });

    const answer = await h.call('POST', '/highlights/tiktok/oauth/complete', { user: ALICE, body });

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_SCOPE_MISSING');
    expect(h.db.highlightTiktokAccount.rows).toEqual([]);
  });
});

describe('the post form and what TikTok requires', () => {
  it('asks TikTok for the creator every time and gives no default', async () => {
    const { accountId } = await ready();

    const path = `/highlights/tiktok/accounts/${accountId}/creator-info`;
    const first = await h.call('GET', path, { user: ALICE });
    await h.call('GET', path, { user: ALICE });
    const foreign = await h.call('GET', path, { user: BOB });

    expect(first.body).toMatchObject({
      nickname: 'Alice on TikTok',
      stitchDisabled: true,
      maxVideoDurationSeconds: 600,
      onlyPrivateAllowed: false,
      limits: { maxGapMinutes: 60, defaultGapMinutes: 30, dailyPostLimit: 15 },
    });
    expect(h.tiktok.count('creator')).toBe(2);
    expect(foreign.status).toBe(404);
  });

  it.each([
    ['no privacy at all', { privacyLevel: undefined }, 400, undefined],
    [
      'a privacy TikTok did not offer',
      { privacyLevel: 'FOLLOWER_OF_CREATOR' },
      400,
      'HIGHLIGHT_TIKTOK_PRIVACY_NOT_ALLOWED',
    ],
    [
      'an interaction the creator has off',
      { allowStitch: true },
      400,
      'HIGHLIGHT_TIKTOK_INTERACTION_NOT_ALLOWED',
    ],
    [
      'disclosure on with nothing chosen',
      { commercialDisclosure: true },
      400,
      'HIGHLIGHT_TIKTOK_DISCLOSURE_INVALID',
    ],
    [
      'a brand chosen with disclosure off',
      { yourBrand: true },
      400,
      'HIGHLIGHT_TIKTOK_DISCLOSURE_INVALID',
    ],
    [
      'private branded content',
      { commercialDisclosure: true, brandedContent: true, privacyLevel: 'SELF_ONLY' },
      400,
      'HIGHLIGHT_TIKTOK_DISCLOSURE_INVALID',
    ],
    ['an old consent', { consentVersion: 'other' }, 400, 'HIGHLIGHT_TIKTOK_CONSENT_REQUIRED'],
    ['no consent', { consentAccepted: false }, 400, undefined],
    [
      'a caption over TikTok’s limit',
      { clips: [{ clipId: 'job-user-alice-clip1', title: 'x'.repeat(2201) }] },
      400,
      undefined,
    ],
  ])('refuses %s', async (_name, overrides, status, errorCode) => {
    const { accountId, jobId, clipIds } = await ready();

    const answer = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds, overrides));

    expect(answer.status).toBe(status);
    expect(answer.body['errorCode']).toBe(errorCode);
    expect(h.db.highlightTiktokPost.rows).toEqual([]);
  });

  it('refuses a clip longer than the creator may post', async () => {
    const { accountId, jobId, clipIds } = await ready();
    h.tiktok.creator.max_video_post_duration_sec = 29;

    const answer = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds));

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_CLIP_TOO_LONG');
  });

  it('accepts only SELF_ONLY while the app is not audited', async () => {
    const { accountId, jobId, clipIds } = await ready();
    await h.configureApp({ audited: false });

    const open = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds));
    const own = await h.create(
      ALICE,
      jobId,
      h.postsBody(accountId, clipIds, { privacyLevel: 'SELF_ONLY' }),
    );

    expect(open.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_UNAUDITED_PRIVATE_ONLY');
    expect(own.status).toBe(201);
  });

  it('keeps another user out of the job, the account and the post', async () => {
    const { accountId, jobId, clipIds } = await ready();
    const made = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds));
    const [post] = made.body['items'] as { id: string }[];
    h.linkAccount(BOB);

    const job = await h.create(BOB, jobId, h.postsBody(`tt-${BOB}`, clipIds), 'key-b');
    const account = await h.create(BOB, jobId, h.postsBody(accountId, clipIds), 'key-c');
    const cancel = await h.call('POST', `/highlights/tiktok/posts/${post?.id ?? ''}/cancel`, {
      user: BOB,
    });
    const list = await h.call('GET', '/highlights/tiktok/posts', { user: BOB });

    expect(job.status).toBe(404);
    expect(account.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_ACCOUNT_NOT_FOUND');
    expect(cancel.status).toBe(404);
    expect(list.body['items']).toEqual([]);
  });
});

describe('the 60-minute rule', () => {
  it('refuses a gap over an hour inside one request', async () => {
    const { accountId, jobId, clipIds } = await ready(2);

    const byGap = await h.create(
      ALICE,
      jobId,
      h.postsBody(accountId, clipIds, { schedule: { startAt: inMinutes(0), gapMinutes: 61 } }),
    );
    const byTime = await h.create(
      ALICE,
      jobId,
      h.postsBody(accountId, clipIds, {
        schedule: {
          startAt: inMinutes(0),
          gapMinutes: 30,
          times: [{ clipId: clipIds[1], publishAt: inMinutes(62) }],
        },
      }),
    );

    expect(byGap.body['errorCode']).toBe('HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE');
    expect(byTime.body['errorCode']).toBe('HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE');
  });

  it('cannot be bypassed with a second request: it chains on the last waiting post', async () => {
    const { accountId, jobId, clipIds } = await ready(3);
    const only = (index: number, minutes: number, key: string) =>
      h.create(
        ALICE,
        jobId,
        h.postsBody(accountId, [clipIds[index] ?? ''], {
          schedule: { startAt: inMinutes(minutes), gapMinutes: 30 },
        }),
        key,
      );

    const alone = await only(0, 120, 'k1');
    const first = await only(0, 50, 'k2');
    const chained = await only(1, 105, 'k3');
    const tooFar = await only(2, 180, 'k4');

    expect(alone.body['errorCode']).toBe('HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE');
    expect(first.status).toBe(201);
    expect(chained.status).toBe(201);
    expect(tooFar.body['errorCode']).toBe('HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE');
  });

  it('rolls clips over the daily cap to the next day at the same pace', async () => {
    const { accountId, jobId, clipIds } = await ready(4);
    h.config = { ...h.config, tiktokDailyPostsPerAccount: 2 };

    const made = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds));

    const times = (made.body['items'] as { publishAt: string }[]).map((item) =>
      Date.parse(item.publishAt),
    );
    const offsets = times.map((time) => Math.round((time - (times[0] ?? 0)) / MINUTE));
    expect(offsets).toEqual([0, 30, 1440, 1470]);
  });

  it('refuses a schedule that would hold a clip longer than allowed', async () => {
    const { accountId, jobId, clipIds } = await ready(3);
    h.config = { ...h.config, tiktokDailyPostsPerAccount: 1, tiktokScheduleMaxHoldHours: 30 };

    const answer = await h.create(ALICE, jobId, h.postsBody(accountId, clipIds));

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_SCHEDULE_TOO_FAR');
    expect(h.db.highlightTiktokPost.rows).toEqual([]);
    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
  });
});

describe('idempotency and duplicates', () => {
  it('answers a replay with the same posts and refuses another body under the key', async () => {
    const { accountId, jobId, clipIds } = await ready();
    const body = h.postsBody(accountId, clipIds);

    const first = await h.create(ALICE, jobId, body);
    const replay = await h.create(ALICE, jobId, body);
    const other = await h.create(ALICE, jobId, { ...body, allowComment: true });
    const twice = await h.create(ALICE, jobId, body, 'key-2');
    const keyless = await h.call('POST', `/highlights/jobs/${jobId}/tiktok/posts`, {
      user: ALICE,
      body,
    });

    expect(first.status).toBe(201);
    expect(replay.body).toEqual(first.body);
    expect(other.body['errorCode']).toBe('HIGHLIGHT_IDEMPOTENCY_CONFLICT');
    expect(twice.body['errorCode']).toBe('HIGHLIGHT_TIKTOK_DUPLICATE_POST');
    expect(keyless.body['errorCode']).toBe('HIGHLIGHT_IDEMPOTENCY_KEY_REQUIRED');
    expect(h.db.highlightTiktokPost.rows).toHaveLength(1);
  });
});
