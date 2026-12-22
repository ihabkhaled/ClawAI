// Deletes and switches that arrive in the middle of a tick, the send history, and what may be deleted.

import { HIGHLIGHT_TIKTOK_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightTiktokPort } from '../../contracts/ports/highlight-tiktok.port';
import { openPolicy } from '../../youtube/__tests__/support/youtube-harness';
import { HighlightTiktokClient } from '../clients/highlight-tiktok.client';
import { ALICE, BOB, TiktokHarness } from './support/tiktok-harness';

const MINUTE = 60_000;
const later = (minutes: number): Date => new Date(Date.now() + minutes * MINUTE);

let h: TiktokHarness;

beforeEach(async () => {
  h = await TiktokHarness.start();
});

afterEach(async () => {
  vi.useRealTimers();
  await h.stop();
});

type Queued = { accountId: string; jobId: string; clipIds: string[] };

async function queued(
  options: { user?: string; clips?: number; jobId?: string; key?: string } = {},
  overrides: Record<string, unknown> = {},
): Promise<Queued> {
  const user = options.user ?? ALICE;
  await h.configureApp();
  const accountId = `tt-${user}`;
  if (!h.db.highlightTiktokAccount.rows.some((row) => row['id'] === accountId)) {
    h.linkAccount(user);
  }
  const job = await h.seedJob(user, {
    clips: options.clips ?? 1,
    ...(options.jobId === undefined ? {} : { id: options.jobId }),
  });
  const body = h.postsBody(accountId, job.clipIds, overrides);
  const made = await h.create(user, job.jobId, body, options.key ?? `key-${user}`);
  expect(made.status).toBe(201);
  return { accountId, ...job };
}

const rows = (): Record<string, unknown>[] => h.db.highlightTiktokPost.rows;
const port = (): HighlightTiktokPort => h.testing.get<HighlightTiktokPort>(HIGHLIGHT_TIKTOK_PORT);

/** Runs `meanwhile` while the sender is asking TikTok for the creator, on the first such call. */
function duringPreparation(meanwhile: () => void): void {
  const client = h.testing.get(HighlightTiktokClient);
  const real = client.creatorInfo.bind(client);
  vi.spyOn(client, 'creatorInfo').mockImplementationOnce(async (token) => {
    meanwhile();
    return real(token);
  });
}

async function publishFirst(): Promise<void> {
  await h.publisher.tick();
  const publishId = h.tiktok.inits[0]?.publishId ?? '';
  h.tiktok.statuses.set(publishId, { status: 'PUBLISH_COMPLETE', postId: 7 });
  await h.publisher.tick(later(1));
  expect(rows()[0]?.['status']).toBe('PUBLISHED');
}

describe('a delete that arrives while a post is being prepared', () => {
  it.each([
    ['the clip', (job: Queued) => [h.db.highlightClip.get(job.clipIds[0] ?? ''), 'DELETED']],
    ['the job', (job: Queued) => [h.db.highlightJob.get(job.jobId), 'DELETING']],
  ] as const)('never sends it when %s was deleted', async (_what, target) => {
    const job = await queued();
    duringPreparation(() => {
      const [row, status] = target(job) as [Record<string, unknown>, string];
      row['status'] = status;
    });

    await h.publisher.tick();
    await h.publisher.tick(later(2));

    expect(h.tiktok.count('init')).toBe(0);
    expect(rows()[0]?.['status']).toBe('CANCELLED');
    expect(await h.files('clips/.tiktok-holds')).toEqual([]);
  });
});

describe('cancelling for a deleted clip or job', () => {
  it('cancels the clip’s waiting post at once and closes its gap', async () => {
    const start = later(10);
    const { clipIds } = await queued(
      { clips: 3 },
      { schedule: { startAt: start.toISOString(), gapMinutes: 30 } },
    );

    await port().cancelForClip(clipIds[0] ?? '');

    expect(rows()[0]?.['status']).toBe('CANCELLED');
    expect(await h.files('clips/.tiktok-holds')).toHaveLength(2);
    const next = (rows()[1]?.['publishAt'] as Date).getTime();
    expect(next).toBeLessThanOrEqual(Date.now() + 60 * MINUTE);
  });

  it('cancels every waiting post of the job, and leaves one TikTok already has', async () => {
    const { jobId } = await queued({ clips: 3 });
    await h.publisher.tick();

    await port().cancelForJob(jobId);
    await port().cancelForJob(jobId);

    expect(rows().map((row) => row['status'])).toEqual(['PROCESSING', 'CANCELLED', 'CANCELLED']);
  });
});

describe('the send history outlives the job', () => {
  async function sendThenDeleteTheJob(): Promise<void> {
    await queued();
    await h.publisher.tick();
    // What deleting the job does to the post rows (they cascade).
    h.db.highlightTiktokPost.rows.splice(0);
  }

  const again = (): Promise<Queued> => queued({ jobId: 'job-again', key: 'key-again' });

  it('still counts a post of a deleted job in the last 24 hours', async () => {
    await sendThenDeleteTheJob();

    const info = await h.call('GET', `/highlights/tiktok/accounts/tt-${ALICE}/creator-info`, {
      user: ALICE,
    });

    expect((info.body['limits'] as Record<string, unknown>)['postsInLast24Hours']).toBe(1);
  });

  it('keeps one minute between a post of a deleted job and the next', async () => {
    await sendThenDeleteTheJob();
    await again();

    await h.publisher.tick();
    expect(h.tiktok.count('init')).toBe(1);
    await h.publisher.tick(later(2));

    expect(h.tiktok.count('init')).toBe(2);
  });

  it('keeps the daily limit', async () => {
    h.config = { ...openPolicy(), tiktokDailyPostsPerAccount: 1 };
    await sendThenDeleteTheJob();
    await again();

    const wait = (rows()[0]?.['publishAt'] as Date).getTime() - Date.now();

    expect(wait).toBeGreaterThan(23 * 60 * MINUTE);
  });

  it('holds no user or TikTok id, and is pruned after 24 hours', async () => {
    await sendThenDeleteTheJob();
    expect(h.db.highlightTiktokSend.rows).toHaveLength(1);
    expect(JSON.stringify(h.db.highlightTiktokSend.rows)).not.toContain(ALICE);

    await h.publisher.tick(later(25 * 60));

    expect(h.db.highlightTiktokSend.rows).toEqual([]);
  });

  it('forgets a call TikTok refused, since nothing was created', async () => {
    await queued();
    h.tiktok.fault('init', { status: 429, code: 'rate_limit_exceeded' });

    await h.publisher.tick();

    expect(h.db.highlightTiktokSend.rows).toEqual([]);
  });
});

describe('a long tick', () => {
  it('takes fresh time for each claim and for the call to TikTok', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    await queued();
    await queued(
      { user: BOB },
      { schedule: { startAt: new Date(start + 5 * MINUTE).toISOString(), gapMinutes: 30 } },
    );
    duringPreparation(() => vi.setSystemTime(Date.now() + 10 * MINUTE));

    await h.publisher.tick();

    expect(h.tiktok.count('init')).toBe(2);
    for (const row of rows()) {
      const asked = (row['initStartedAt'] as Date).getTime();
      expect(asked - start).toBeGreaterThanOrEqual(10 * MINUTE);
      expect((row['pullExpiresAt'] as Date).getTime() - asked).toBe(120 * MINUTE);
    }
  });
});

describe('a switch turned off while posts are being sent', () => {
  it.each([
    ['the kill switch', () => Object.assign(h.config, { killSwitch: true })],
    ['the feature', () => Object.assign(h.config, { featureEnabled: false })],
  ])('holds them, and sends them once %s is back', async (_name, close) => {
    await queued();
    await queued({ user: BOB });
    duringPreparation(close);

    await h.publisher.tick();

    expect(h.tiktok.count('init')).toBe(0);
    expect(rows().map((row) => row['status'])).toEqual(['QUEUED', 'QUEUED']);
    h.config = openPolicy();
    await h.publisher.tick(later(1));
    expect(h.tiktok.count('init')).toBe(2);
  });

  it('holds them when the administrator switches the app off', async () => {
    await queued();
    duringPreparation(() => {
      Object.assign(h.db.highlightTiktokAppConfig.rows[0] ?? {}, { enabled: false });
    });

    await h.publisher.tick();

    expect(h.tiktok.count('init')).toBe(0);
    expect(rows()[0]?.['status']).toBe('QUEUED');
  });
});

describe('deleting the clip’s files after posting', () => {
  const rendition = (): Record<string, unknown> => h.db.highlightRendition.rows[0] ?? {};
  const clipStatus = (): unknown => h.db.highlightClip.rows[0]?.['status'];

  /** A second finished file of the clip, on disk. */
  async function addRendition(aspect: string, renderVersion: number): Promise<string> {
    const { jobId, clipId } = rows()[0] as { jobId: string; clipId: string };
    const assetId = `${clipId}-${aspect}-${String(renderVersion)}`;
    const relativePath = `clips/${jobId}/${assetId}.mp4`;
    const { writeFile } = await import('node:fs/promises');
    await writeFile(`${h.root}/${relativePath}`, 'NEWNEWNEW');
    h.db.highlightAsset.add({ id: assetId, jobId, kind: 'CLIP_VIDEO', relativePath, bytes: 9n });
    h.db.highlightRendition.add({
      id: `${assetId}-rendition`,
      clipId,
      aspect,
      renderVersion,
      status: 'READY',
      videoAssetId: assetId,
      thumbnailAssetId: null,
      captionsAssetId: null,
    });
    return `${assetId}.mp4`;
  }

  it.each([
    ['a newer re-cut', 'PORTRAIT', 2],
    ['another shape', 'LANDSCAPE', 1],
  ])('keeps %s and leaves the clip ready', async (_what, aspect, version) => {
    const { jobId } = await queued();
    const kept = await addRendition(aspect, version);

    await publishFirst();

    expect(await h.files(`clips/${jobId}`)).toEqual([kept]);
    expect(rendition()['status']).toBe('EXPIRED');
    expect(clipStatus()).toBe('READY');
  });

  it('keeps a file that was rendered again in place', async () => {
    const { jobId } = await queued();
    await addRendition('PORTRAIT', 2);
    const newer = h.db.highlightRendition.rows.pop() ?? {};
    Object.assign(rendition(), { videoAssetId: newer['videoAssetId'] });

    await publishFirst();

    expect(await h.files(`clips/${jobId}`)).toHaveLength(2);
    expect(clipStatus()).toBe('READY');
  });

  it.each([
    ['waiting', 'QUEUED', null],
    ['failed', 'FAILED', null],
    ['unknown', 'OUTCOME_UNKNOWN', null],
  ])('keeps the file a %s YouTube upload may still send', async (_what, status, videoId) => {
    const { jobId, clipIds } = await queued();
    h.db.highlightPublication.add({
      clipId: clipIds[0],
      renditionId: rendition()['id'],
      status,
      videoId,
    });

    await publishFirst();

    expect(await h.files(`clips/${jobId}`)).toHaveLength(1);
    expect(clipStatus()).toBe('READY');
  });

  it('deletes it when the failed upload already reached YouTube', async () => {
    const { jobId, clipIds } = await queued();
    h.db.highlightPublication.add({
      clipId: clipIds[0],
      renditionId: rendition()['id'],
      status: 'FAILED',
      videoId: 'on-youtube',
    });

    await publishFirst();

    expect(await h.files(`clips/${jobId}`)).toEqual([]);
    expect(clipStatus()).toBe('EXPIRED');
  });
});
