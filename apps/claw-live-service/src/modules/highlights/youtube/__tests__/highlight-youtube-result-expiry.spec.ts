import { Logger } from '@nestjs/common';

import { HighlightYoutubeUploadClient } from '../clients/highlight-youtube-upload.client';
import { ALICE, YoutubeHarness } from './support/youtube-harness';

// ADR-249: the YouTube queue is a download. From the deadline on nothing new is queued, nothing
// waiting starts, and no further byte of a running upload is sent.

let world: YoutubeHarness;
let jobId: string;
let clipIds: string[];
const ACCOUNT = `acc-${ALICE}`;
const DEADLINE = new Date(Date.now() + 3_600_000);

beforeEach(async () => {
  for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation(() => {});
  }
  world = await YoutubeHarness.start();
  await world.configureApp();
  world.linkChannel(ALICE);
  ({ jobId, clipIds } = world.seedJob(ALICE, { clips: 2, job: { clipsExpireAt: DEADLINE } }));
});

afterEach(async () => {
  vi.useRealTimers();
  await world.stop();
  vi.restoreAllMocks();
});

const atDeadline = (offsetMs = 0): void => {
  vi.useFakeTimers({ toFake: ['Date'], now: DEADLINE.getTime() + offsetMs });
};
const publish = (key: string) => world.publish(ALICE, clipIds[0] ?? '', ACCOUNT, key);
const row = () => world.db.highlightPublication.rows[0]!;
const expireJob = (): void => {
  world.db.highlightJob.get(jobId)['clipsExpireAt'] = new Date(Date.now() - 1);
};

describe('queuing an upload', () => {
  it('is accepted one millisecond before the deadline', async () => {
    atDeadline(-1);
    await expect(publish('k1')).resolves.toMatchObject({ status: 201 });
  });

  it('is refused at the deadline, for one clip and for the whole job', async () => {
    atDeadline();
    const one = await publish('k1');
    expect(one).toMatchObject({ status: 410, body: { errorCode: 'HIGHLIGHT_RESULTS_EXPIRED' } });
    const all = await world.call('POST', `/highlights/jobs/${jobId}/publications`, {
      user: ALICE,
      body: world.publishBody(ACCOUNT),
      headers: { 'idempotency-key': 'k2' },
    });
    expect(all).toMatchObject({ status: 410, body: { errorCode: 'HIGHLIGHT_RESULTS_EXPIRED' } });
    expect(world.db.highlightPublication.rows).toHaveLength(0);
  });

  it('cannot be tried again after the deadline', async () => {
    await publish('k1');
    Object.assign(row(), { status: 'FAILED', activeKey: null });
    atDeadline();

    const answer = await world.call(
      'POST',
      `/highlights/publications/${String(row()['id'])}/retry`,
      {
        user: ALICE,
        body: {},
      },
    );

    expect(answer).toMatchObject({ status: 410, body: { errorCode: 'HIGHLIGHT_RESULTS_EXPIRED' } });
    expect(row()['status']).toBe('FAILED');
  });

  it('queues no automatic upload of an expired job', async () => {
    Object.assign(world.db.highlightJob.get(jobId), {
      autoUpload: true,
      youtubeAccountId: ACCOUNT,
      aspect: 'PORTRAIT',
    });
    expireJob();

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);

    expect(world.db.highlightPublication.rows).toHaveLength(0);
  });
});

describe('the upload queue', () => {
  beforeEach(async () => {
    await expect(publish('k1')).resolves.toMatchObject({ status: 201 });
  });

  it('never starts an upload that is still waiting at the deadline', async () => {
    expireJob();

    await world.tick();

    expect(row()).toMatchObject({ status: 'FAILED', errorCode: 'HIGHLIGHT_RESULTS_EXPIRED' });
    expect(world.google.calls('init')).toHaveLength(0);
    expect(world.google.calls('chunk')).toHaveLength(0);
  });

  it('sends no further chunk once the deadline passes during an upload', async () => {
    const client = world.testing.get(HighlightYoutubeUploadClient);
    const send = client.putChunk.bind(client);
    vi.spyOn(client, 'putChunk').mockImplementation(async (chunk) => {
      const reply = await send(chunk);
      atDeadline();
      return reply;
    });

    await world.tick();

    expect(world.google.calls('chunk')).toHaveLength(1);
    expect(row()).toMatchObject({ status: 'FAILED', errorCode: 'HIGHLIGHT_RESULTS_EXPIRED' });
    expect(row()['videoId']).toBeNull();
  });

  it('still asks YouTube about a file it had already sent whole', async () => {
    const client = world.testing.get(HighlightYoutubeUploadClient);
    const send = client.putChunk.bind(client);
    vi.spyOn(client, 'putChunk').mockImplementation(async (chunk) => {
      const last = chunk.start + chunk.bytes.length === chunk.totalBytes;
      const reply = await send(chunk);
      if (last) atDeadline();
      return reply;
    });

    await world.tick();

    expect(row()).toMatchObject({ status: 'PROCESSING', videoId: 'video-1' });
  });
});
