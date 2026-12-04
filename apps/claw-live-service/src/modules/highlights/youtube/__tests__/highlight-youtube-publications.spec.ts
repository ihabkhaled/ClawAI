import { ALICE, BOB, cleanExplanation, YoutubeHarness } from './support/youtube-harness';

let world: YoutubeHarness;
let jobId: string;
let clipId: string;
const ACCOUNT = `acc-${ALICE}`;

beforeEach(async () => {
  world = await YoutubeHarness.start();
  await world.configureApp();
  world.linkChannel(ALICE);
  const seeded = world.seedJob(ALICE, { clips: 3 });
  jobId = seeded.jobId;
  clipId = seeded.clipIds[0] ?? '';
});

afterEach(async () => {
  await world.stop();
});

function publications() {
  return world.db.highlightPublication.rows;
}

describe('POST /highlights/clips/:id/publications', () => {
  it('queues the upload with the clip text frozen as it is', async () => {
    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.status).toBe(201);
    expect(answer.body['items']).toMatchObject([
      { clipId, status: 'QUEUED', visibility: 'PRIVATE', aspect: 'PORTRAIT', videoId: null },
    ]);
    expect(publications()[0]).toMatchObject({
      userId: ALICE,
      title: 'Title 1',
      tags: 'one,two words',
      activeKey: `${clipId}-PORTRAIT:${ACCOUNT}`,
    });
    expect(world.google.calls('init')).toHaveLength(0);
  });

  it('answers a repeated Idempotency-Key with the first upload and refuses another body', async () => {
    const first = await world.publish(ALICE, clipId, ACCOUNT);
    const again = await world.publish(ALICE, clipId, ACCOUNT);
    const other = await world.call('POST', `/highlights/clips/${clipId}/publications`, {
      user: ALICE,
      body: world.publishBody(ACCOUNT, { madeForKids: true }),
      headers: { 'idempotency-key': 'key-1' },
    });

    expect(again.body).toEqual(first.body);
    expect(other.status).toBe(409);
    expect(other.body['errorCode']).toBe('HIGHLIGHT_IDEMPOTENCY_CONFLICT');
    expect(publications()).toHaveLength(1);
  });

  it('needs a well formed Idempotency-Key', async () => {
    for (const key of ['', `auto/${jobId}`]) {
      const answer = await world.publish(ALICE, clipId, ACCOUNT, key);

      expect(answer.body['errorCode']).toBe('HIGHLIGHT_IDEMPOTENCY_KEY_REQUIRED');
    }
  });

  it('allows one live upload of a file to a channel', async () => {
    await world.publish(ALICE, clipId, ACCOUNT, 'key-1');

    const second = await world.publish(ALICE, clipId, ACCOUNT, 'key-2');

    expect(second.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_DUPLICATE_PUBLICATION');
  });

  it.each(['madeForKids', 'paidPromotion', 'syntheticMedia'])(
    'has no default for %s',
    async (field) => {
      for (const value of [undefined, null]) {
        const answer = await world.call('POST', `/highlights/clips/${clipId}/publications`, {
          user: ALICE,
          body: world.publishBody(ACCOUNT, { [field]: value }),
          headers: { 'idempotency-key': 'k' },
        });

        expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_DECLARATIONS_REQUIRED');
      }
      expect(publications()).toHaveLength(0);
    },
  );

  it.each([
    ['a youtu.be address filed under another platform', { watchUrl: 'https://youtu.be/abc' }],
    ['a googlevideo address', { sourceUrl: 'https://r1.googlevideo.com./videoplayback?x=1' }],
  ])('never uploads %s', async (_name, change) => {
    Object.assign(world.db.highlightJob.get(jobId), change);

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN');
    expect(publications()).toHaveLength(0);
  });

  it('needs the rights attestation', async () => {
    world.attested.mockResolvedValue(false);

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(answer.status).toBe(403);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_RIGHTS_REQUIRED');
    expect(world.attested).toHaveBeenCalledWith(ALICE, jobId);
  });

  it("answers 404 for another user's clip and never uses another user's channel", async () => {
    world.linkChannel(BOB);

    const foreignClip = await world.publish(BOB, clipId, `acc-${BOB}`);
    const foreignChannel = await world.publish(ALICE, clipId, `acc-${BOB}`);

    expect(foreignClip.status).toBe(404);
    expect(foreignChannel.status).toBe(404);
    expect(foreignChannel.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND');
    expect(publications()).toHaveLength(0);
  });

  it('refuses a user without HIGHLIGHTS_USE', async () => {
    world.permissions.set(ALICE, []);

    expect((await world.publish(ALICE, clipId, ACCOUNT)).status).toBe(403);
  });

  it.each([
    ['featureEnabled false', { featureEnabled: false }],
    ['the kill switch', { killSwitch: true }],
    ['uploads disabled', { uploadsEnabled: false }],
  ])('blocks new publishing with %s', async (_name, change) => {
    Object.assign(world.config, change);

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect([403, 422]).toContain(answer.status);
    expect(publications()).toHaveLength(0);
  });

  it('refuses text that YouTube would refuse instead of cutting it', async () => {
    // 499 characters stored, but YouTube counts 503: two quotes for each of the two spaced tags.
    const tags = `${'a'.repeat(247)} b,${'c'.repeat(247)} d`;
    world.db.highlightClip.get(clipId)['tags'] = tags;

    const answer = await world.publish(ALICE, clipId, ACCOUNT);

    expect(tags.length).toBeLessThanOrEqual(500);
    expect(answer.body['errorCode']).toBe('HIGHLIGHT_CLIP_TEXT_INVALID');
    expect(publications()).toHaveLength(0);
  });

  it('refuses a clip that is not ready or has lost its file', async () => {
    world.db.highlightAsset.get(`${clipId}-PORTRAIT-asset`)['deletedAt'] = new Date();
    expect((await world.publish(ALICE, clipId, ACCOUNT)).body['errorCode']).toBe(
      'HIGHLIGHT_ASSET_MISSING',
    );
    world.db.highlightClip.get(clipId)['status'] = 'RENDERING';
    expect((await world.publish(ALICE, clipId, ACCOUNT)).body['errorCode']).toBe(
      'HIGHLIGHT_CLIP_NOT_READY',
    );
  });
});

describe('POST /highlights/jobs/:id/publications', () => {
  const publishJob = (userId: string, body: Record<string, unknown>, key = 'job-key') =>
    world.call('POST', `/highlights/jobs/${jobId}/publications`, {
      user: userId,
      body,
      headers: { 'idempotency-key': key },
    });

  it('queues every ready clip once, skipping those already queued', async () => {
    await world.publish(ALICE, clipId, ACCOUNT, 'single');

    const answer = await publishJob(ALICE, world.publishBody(ACCOUNT));
    const again = await publishJob(ALICE, world.publishBody(ACCOUNT));
    const nothing = await publishJob(ALICE, world.publishBody(ACCOUNT), 'second');

    expect(answer.status).toBe(201);
    expect(answer.body['items']).toHaveLength(2);
    expect(again.body).toEqual(answer.body);
    expect(nothing.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_DUPLICATE_PUBLICATION');
    expect(publications()).toHaveLength(3);
  });

  it('queues only the named clips and 404s a clip of another job', async () => {
    const other = world.seedJob(BOB);

    const foreign = await publishJob(
      ALICE,
      world.publishBody(ACCOUNT, { clipIds: [clipId, other.clipIds[0]] }),
    );
    const named = await publishJob(ALICE, world.publishBody(ACCOUNT, { clipIds: [clipId] }));

    expect(foreign.status).toBe(404);
    expect(named.body['items']).toMatchObject([{ clipId }]);
  });

  it("404s another user's job", async () => {
    world.linkChannel(BOB);

    expect((await publishJob(BOB, world.publishBody(`acc-${BOB}`))).status).toBe(404);
  });
});

describe('cancel, retry and visibility', () => {
  const act = (userId: string, id: unknown, action: string, body: unknown = {}) =>
    world.call('POST', `/highlights/publications/${String(id)}/${action}`, { user: userId, body });

  async function queued(): Promise<string> {
    await world.publish(ALICE, clipId, ACCOUNT);
    return String(publications()[0]?.['id']);
  }

  it('is owner-scoped on every route', async () => {
    const id = await queued();

    for (const [action, body] of [
      ['cancel', {}],
      ['retry', {}],
      ['visibility', { visibility: 'PUBLIC' }],
    ] as const) {
      expect((await act(BOB, id, action, body)).status).toBe(404);
    }
    expect(publications()[0]).toMatchObject({ status: 'QUEUED', visibility: 'PRIVATE' });
  });

  it('cancels once, frees the key and stays allowed with the feature off', async () => {
    const id = await queued();
    world.config.killSwitch = true;

    const cancelled = await act(ALICE, id, 'cancel');
    const again = await act(ALICE, id, 'cancel');

    expect(cancelled.body['status']).toBe('CANCELLED');
    expect(again.body['status']).toBe('CANCELLED');
    expect(publications()[0]?.['activeKey']).toBeNull();
    expect((await act(ALICE, id, 'retry')).status).toBe(409);
  });

  it('changes the visibility only before the upload starts', async () => {
    const id = await queued();

    expect((await act(ALICE, id, 'visibility', { visibility: 'UNLISTED' })).body).toMatchObject({
      visibility: 'UNLISTED',
    });
    publications()[0]!['uploadSessionCipher'] = 'sealed';
    expect((await act(ALICE, id, 'visibility', { visibility: 'PUBLIC' })).status).toBe(409);
  });

  it('asks the user to accept a duplicate before retrying an unknown outcome', async () => {
    const id = await queued();
    Object.assign(publications()[0]!, { status: 'OUTCOME_UNKNOWN' });

    const refused = await act(ALICE, id, 'retry', {});
    const accepted = await act(ALICE, id, 'retry', { acceptDuplicateRisk: true });

    expect(refused.body['errorCode']).toBe('HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN');
    expect(accepted.body).toMatchObject({ status: 'QUEUED', errorCode: null });
    expect(publications()[0]).toMatchObject({ attempts: 0, uploadSessionCipher: null });
  });

  it('never sends a video YouTube already has an id for', async () => {
    const id = await queued();
    Object.assign(publications()[0]!, { status: 'FAILED', videoId: 'v9', activeKey: null });

    expect((await act(ALICE, id, 'retry', { acceptDuplicateRisk: true })).status).toBe(409);
  });

  it('takes the edited clip text only after the text was refused', async () => {
    const id = await queued();
    world.db.highlightClip.get(clipId)['title'] = 'Edited title';
    Object.assign(publications()[0]!, { status: 'FAILED', activeKey: null });
    await act(ALICE, id, 'retry');
    expect(publications()[0]?.['title']).toBe('Title 1');

    Object.assign(publications()[0]!, {
      status: 'FAILED',
      activeKey: null,
      errorCode: 'HIGHLIGHT_CLIP_TEXT_INVALID',
    });
    await act(ALICE, id, 'retry');
    expect(publications()[0]?.['title']).toBe('Edited title');
  });

  it('checks the rights again on a retry', async () => {
    const id = await queued();
    Object.assign(publications()[0]!, { status: 'FAILED', activeKey: null });
    world.attested.mockResolvedValue(false);

    expect((await act(ALICE, id, 'retry')).body['errorCode']).toBe('HIGHLIGHT_RIGHTS_REQUIRED');
  });
});

describe('enqueueForJob (auto-upload)', () => {
  beforeEach(() => {
    Object.assign(world.db.highlightJob.get(jobId), {
      autoUpload: true,
      youtubeAccountId: ACCOUNT,
    });
  });

  it('queues only the portrait file of a BOTH job, once', async () => {
    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(3);
    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);

    expect(publications()).toHaveLength(3);
    expect(publications().map((row) => String(row['renditionId']).endsWith('-PORTRAIT'))).toEqual([
      true,
      true,
      true,
    ]);
    expect(publications()[0]).toMatchObject({ idempotencyKey: `auto/${jobId}`, status: 'QUEUED' });
  });

  it('stays idempotent when two deliveries run at once', async () => {
    const counts = await Promise.all([
      world.port.enqueueForJob(jobId),
      world.port.enqueueForJob(jobId),
    ]);

    expect(counts[0]! + counts[1]!).toBe(3);
    expect(publications()).toHaveLength(3);
  });

  it('never queues again what the user cancelled', async () => {
    await world.port.enqueueForJob(jobId);
    await world.port.cancelForClip(clipId);

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);
    expect(publications()).toHaveLength(3);
  });

  it('uploads the landscape file of a LANDSCAPE job', async () => {
    world.db.highlightJob.get(jobId)['aspect'] = 'LANDSCAPE';

    await world.port.enqueueForJob(jobId);

    expect(String(publications()[0]?.['renditionId'])).toMatch(/-LANDSCAPE$/);
  });

  it.each([
    ['a YouTube source', { platform: 'YOUTUBE' }],
    ['auto-upload off', { autoUpload: false }],
    ['a failed job', { status: 'FAILED' }],
    ['a missing declaration', { publishDefaults: { madeForKids: false, paidPromotion: null } }],
    ["another user's channel", { youtubeAccountId: `acc-${BOB}` }],
  ])('queues nothing for %s', async (_name, change) => {
    world.linkChannel(BOB);
    Object.assign(world.db.highlightJob.get(jobId), change);

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);
    expect(publications()).toHaveLength(0);
  });

  it('queues nothing without the attestation or with the gate closed', async () => {
    world.attested.mockResolvedValue(false);
    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);
    world.attested.mockResolvedValue(true);
    world.config.killSwitch = true;
    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(0);
    expect(publications()).toHaveLength(0);
  });

  it('holds the uploads of a channel that must be connected again', async () => {
    world.db.highlightYoutubeAccount.get(ACCOUNT)['status'] = 'REAUTH_REQUIRED';

    await world.port.enqueueForJob(jobId);

    expect(publications()[0]).toMatchObject({
      status: 'QUEUED',
      errorCode: 'HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED',
    });
    await expect(world.tick()).resolves.toBe(0);
  });

  it('shows a clip whose text YouTube would refuse as a failed upload', async () => {
    world.db.highlightClip.get(clipId)['title'] = '';

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(2);

    expect(publications().find((row) => row['clipId'] === clipId)).toMatchObject({
      status: 'FAILED',
      errorCode: 'HIGHLIGHT_CLIP_TEXT_INVALID',
      activeKey: null,
    });
  });
});

describe('what auto-upload may send without a person looking', () => {
  beforeEach(() => {
    Object.assign(world.db.highlightJob.get(jobId), {
      autoUpload: true,
      youtubeAccountId: ACCOUNT,
    });
  });

  function explain(index: number, explanation: unknown, ofJob = jobId): void {
    world.db.highlightClip.get(`${ofJob}-clip${String(index)}`)['explanation'] = explanation;
  }

  function queuedClips(): string[] {
    return publications().map((row) => String(row['clipId']));
  }

  it.each([
    'NEEDS_CONTEXT',
    'MISLEADING_CUT',
    'MINOR_AT_RISK',
    'PRIVATE_INFO',
    'GRAPHIC',
    'SELF_HARM',
    'HATE_OR_HARASSMENT',
  ])('never uploads a clip flagged %s', async (flag) => {
    explain(1, cleanExplanation({ flags: ['WEAK_HOOK', flag] }));

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(2);

    expect(queuedClips()).not.toContain(clipId);
  });

  it.each(['WEAK_HOOK', 'AD_OR_SPONSOR'])('still uploads a clip flagged only %s', async (flag) => {
    explain(1, cleanExplanation({ flags: [flag] }));

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(3);
  });

  it.each([
    ['no explanation', null],
    ['an explanation that does not parse', { reason: 'x', flags: ['NOT_A_FLAG'] }],
    ['a disputed frame check', cleanExplanation({ verification: 'DISPUTED' })],
    ['no frame check', cleanExplanation({ verification: 'UNAVAILABLE' })],
    ['an unchecked clip', cleanExplanation({ verification: null })],
    ['a hard cut', cleanExplanation({ boundary: 'HARD' })],
    ['an unknown cut', cleanExplanation({ boundary: null })],
  ])('never uploads a clip with %s', async (_name, explanation) => {
    explain(1, explanation);

    await expect(world.port.enqueueForJob(jobId)).resolves.toBe(2);

    expect(queuedClips()).not.toContain(clipId);
  });

  it('leaves a held clip to be published by hand', async () => {
    explain(1, cleanExplanation({ flags: ['GRAPHIC'] }));
    await world.port.enqueueForJob(jobId);

    const manual = await world.publish(ALICE, clipId, ACCOUNT, 'by-hand');

    expect(manual.status).toBe(201);
  });

  it('uploads at most 5 clips of one job, best rank first, however often it is asked', async () => {
    const big = world.seedJob(ALICE, {
      id: 'job-big',
      clips: 8,
      job: { autoUpload: true, youtubeAccountId: ACCOUNT },
    });
    explain(2, cleanExplanation({ flags: ['SELF_HARM'] }), 'job-big');

    await expect(world.port.enqueueForJob(big.jobId)).resolves.toBe(5);
    await expect(world.port.enqueueForJob(big.jobId)).resolves.toBe(0);

    expect(queuedClips().sort()).toEqual(
      [1, 3, 4, 5, 6].map((rank) => `job-big-clip${String(rank)}`),
    );
  });

  it('never promotes a sixth clip after one of the five is gone', async () => {
    const big = world.seedJob(ALICE, {
      id: 'job-big',
      clips: 8,
      job: { autoUpload: true, youtubeAccountId: ACCOUNT },
    });
    await world.port.enqueueForJob(big.jobId);
    world.db.highlightClip.get('job-big-clip1')['status'] = 'DELETED';

    await expect(world.port.enqueueForJob(big.jobId)).resolves.toBe(0);

    expect(publications()).toHaveLength(5);
  });
});

describe('the visibility of an automatic upload (ADR-270)', () => {
  beforeEach(() => {
    Object.assign(world.db.highlightJob.get(jobId), {
      autoUpload: true,
      youtubeAccountId: ACCOUNT,
    });
  });

  it.each(['PUBLIC', 'UNLISTED', 'PRIVATE'])(
    'is queued and sent as the %s the job asked for',
    async (visibility) => {
      world.db.highlightJob.get(jobId)['visibility'] = visibility;

      await world.port.enqueueForJob(jobId);
      expect(publications().map((row) => row['visibility'])).toEqual([
        visibility,
        visibility,
        visibility,
      ]);
      await world.tick();

      const sent = world.google.sessions.map(
        (session) =>
          (session.metadata as { status: { privacyStatus: string } }).status.privacyStatus,
      );
      expect(sent.length).toBeGreaterThan(0);
      expect(new Set(sent)).toEqual(new Set([visibility.toLowerCase()]));
    },
  );

  it.each([null, 'EVERYONE'])('is private when the job holds %s', async (visibility) => {
    world.db.highlightJob.get(jobId)['visibility'] = visibility;

    await world.port.enqueueForJob(jobId);

    expect(new Set(publications().map((row) => row['visibility']))).toEqual(new Set(['PRIVATE']));
  });

  it('keeps the safety filters whatever the visibility', async () => {
    world.db.highlightJob.get(jobId)['visibility'] = 'PUBLIC';
    const flagged = world.seedJob(ALICE, {
      id: 'job-flagged',
      clips: 1,
      job: { autoUpload: true, youtubeAccountId: ACCOUNT, visibility: 'PUBLIC' },
    });
    Object.assign(world.db.highlightClip.get(flagged.clipIds[0] ?? ''), {
      explanation: { broken: true },
    });

    await expect(world.port.enqueueForJob(flagged.jobId)).resolves.toBe(0);
  });

  it('can be changed afterwards like any upload', async () => {
    await world.port.enqueueForJob(jobId);
    const id = String(publications()[0]?.['id']);

    const answer = await world.call('POST', `/highlights/publications/${id}/visibility`, {
      user: ALICE,
      body: { visibility: 'UNLISTED' },
    });

    expect(answer.status).toBeLessThan(300);
    expect(publications()[0]?.['visibility']).toBe('UNLISTED');
  });

  it('says on the wire which uploads are automatic', async () => {
    await world.port.enqueueForJob(jobId);
    const cancelled = await world.call(
      'POST',
      `/highlights/publications/${String(publications()[0]?.['id'])}/cancel`,
      { user: ALICE, body: {} },
    );

    expect(cancelled.body).toMatchObject({ isAutomatic: true, visibility: 'PRIVATE' });
  });

  it('leaves the visibility of an upload made by hand to the user', async () => {
    const other = world.seedJob(ALICE, { id: 'job-manual' });
    const answer = await world.call(
      'POST',
      `/highlights/clips/${other.clipIds[0] ?? ''}/publications`,
      {
        user: ALICE,
        body: world.publishBody(ACCOUNT, { visibility: 'PUBLIC' }),
        headers: { 'idempotency-key': 'public-by-hand' },
      },
    );

    expect(answer.status).toBe(201);
    expect(answer.body).toMatchObject({
      items: [{ isAutomatic: false, visibility: 'PUBLIC' }],
    });

    await world.tick();

    expect(world.google.sessions[0]?.metadata).toMatchObject({
      status: { privacyStatus: 'public' },
    });
  });
});

describe('cancelForJob and cancelForClip', () => {
  const row = (extra: Record<string, unknown>) =>
    world.db.highlightPublication.add({ userId: ALICE, jobId, clipId, ...extra });

  it('stops pending uploads and calls a sent one unknown, never cancelled', async () => {
    const waiting = row({ status: 'WAITING_QUOTA' });
    const sent = row({
      status: 'UPLOADING',
      uploadSessionCipher: 'sealed',
      totalBytes: 10n,
      bytesSent: 10n,
      activeKey: 'k',
    });
    const done = row({ status: 'PUBLISHED', videoId: 'v1' });

    await world.port.cancelForJob(jobId);
    await world.port.cancelForJob(jobId);

    expect(waiting).toMatchObject({ status: 'CANCELLED', generation: 1 });
    expect(sent).toMatchObject({ status: 'OUTCOME_UNKNOWN', activeKey: 'k' });
    expect(done).toMatchObject({ status: 'PUBLISHED', generation: 0 });
  });

  it('touches only the uploads of that clip', async () => {
    const mine = row({ status: 'QUEUED' });
    const other = row({ status: 'QUEUED', clipId: 'other-clip' });

    await world.port.cancelForClip(clipId);

    expect(mine['status']).toBe('CANCELLED');
    expect(other['status']).toBe('QUEUED');
  });
});
