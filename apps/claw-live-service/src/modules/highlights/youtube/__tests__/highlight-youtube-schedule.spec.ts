import { ALICE, type CallResult, YoutubeHarness } from './support/youtube-harness';

let world: YoutubeHarness;
let jobId: string;
let clipIds: string[];
const ACCOUNT = `acc-${ALICE}`;
const MINUTE = 60_000;

beforeEach(async () => {
  world = await YoutubeHarness.start();
  await world.configureApp();
  world.linkChannel(ALICE);
  ({ jobId, clipIds } = world.seedJob(ALICE, { clips: 3 }));
});

afterEach(async () => {
  await world.stop();
});

const inMinutes = (minutes: number): string =>
  new Date(Date.now() + minutes * MINUTE).toISOString();

function rows() {
  return world.db.highlightPublication.rows;
}

function row(index = 0) {
  return rows()[index]!;
}

const publishAt = (index: number): number => (row(index)['publishAt'] as Date).getTime();

function publishJob(
  schedule: Record<string, unknown>,
  key = 'batch',
  overrides: Record<string, unknown> = {},
): Promise<CallResult> {
  return world.call('POST', `/highlights/jobs/${jobId}/publications`, {
    user: ALICE,
    body: world.publishBody(ACCOUNT, { visibility: 'PUBLIC', schedule, ...overrides }),
    headers: { 'idempotency-key': key },
  });
}

function setVisibility(index: number, visibility: string): Promise<CallResult> {
  return world.call('POST', `/highlights/publications/${String(row(index)['id'])}/visibility`, {
    user: ALICE,
    body: { visibility },
  });
}

describe('queueing a spaced batch', () => {
  it('gives each clip its time in job order, with an override', async () => {
    const startAt = inMinutes(60);
    const own = inMinutes(75);

    const answer = await publishJob({
      startAt,
      gapMinutes: 30,
      times: [{ clipId: clipIds[1], publishAt: own }],
    });

    expect(answer.status).toBe(201);
    expect(answer.body['items']).toMatchObject([
      { clipId: clipIds[0], publishAt: startAt, visibility: 'PUBLIC' },
      { clipId: clipIds[1], publishAt: own },
      { clipId: clipIds[2], publishAt: new Date(Date.parse(startAt) + 60 * MINUTE).toISOString() },
    ]);
    expect(row()).toMatchObject({ scheduleGapMinutes: 30, scheduleHash: expect.any(String) });
  });

  it('schedules a single clip', async () => {
    const startAt = inMinutes(60);

    const answer = await world.call('POST', `/highlights/clips/${clipIds[0] ?? ''}/publications`, {
      user: ALICE,
      body: world.publishBody(ACCOUNT, {
        visibility: 'PUBLIC',
        schedule: { startAt, gapMinutes: 30 },
      }),
      headers: { 'idempotency-key': 'one' },
    });

    expect(answer.body['items']).toMatchObject([{ publishAt: startAt }]);
  });

  it.each([
    ['HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE', 60, 61, {}],
    ['HIGHLIGHT_SCHEDULE_IN_PAST', 1, 30, {}],
    ['HIGHLIGHT_SCHEDULE_TOO_FAR', 45 * 24 * 60, 30, {}],
    ['HIGHLIGHT_SCHEDULE_NEEDS_PUBLIC', 60, 30, { visibility: 'UNLISTED' }],
  ])('refuses the whole request with %s', async (code, start, gapMinutes, overrides) => {
    const answer = await publishJob(
      { startAt: inMinutes(start), gapMinutes },
      'refused',
      overrides,
    );

    expect([answer.status, answer.body['errorCode']]).toEqual([400, code]);
    expect(rows()).toHaveLength(0);
  });

  it('refuses a malformed schedule', async () => {
    const twice = { clipId: clipIds[0], publishAt: inMinutes(60) };
    const bad = [
      { startAt: 'tomorrow', gapMinutes: 30 },
      { startAt: inMinutes(60), gapMinutes: 0 },
      { startAt: inMinutes(60), gapMinutes: 1.5 },
      { startAt: inMinutes(60), gapMinutes: 30, times: [twice, twice] },
    ];

    for (const schedule of bad) expect((await publishJob(schedule)).status).toBe(400);
    expect(rows()).toHaveLength(0);
  });

  it('holds the gap the policy allows', async () => {
    world.config = { ...world.config, youtubeScheduleMaxGapMinutes: 20 };

    const answer = await publishJob({ startAt: inMinutes(60), gapMinutes: 30 });

    expect(answer.body['errorCode']).toBe('HIGHLIGHT_SCHEDULE_GAP_TOO_LARGE');
  });

  it('answers a repeat with the first uploads and refuses another schedule under the key', async () => {
    const schedule = { startAt: inMinutes(60), gapMinutes: 30 };
    const first = await publishJob(schedule);

    const again = await publishJob(schedule);
    const moved = await publishJob({ ...schedule, gapMinutes: 45 });
    const unscheduled = await publishJob(schedule, 'batch', { schedule: undefined });

    expect(again.body).toEqual(first.body);
    for (const other of [moved, unscheduled]) {
      expect(other.body['errorCode']).toBe('HIGHLIGHT_IDEMPOTENCY_CONFLICT');
    }
    expect(rows()).toHaveLength(3);
  });

  it('hides the time while not PUBLIC and restores it when PUBLIC again', async () => {
    const startAt = inMinutes(60);
    await publishJob({ startAt, gapMinutes: 30 });

    const hidden = await setVisibility(0, 'PRIVATE');
    const restored = await setVisibility(0, 'PUBLIC');

    expect(hidden.body).toMatchObject({ visibility: 'PRIVATE', publishAt: null });
    expect(restored.body).toMatchObject({ visibility: 'PUBLIC', publishAt: startAt });
    await world.tick();
    expect(world.google.sessions[0]?.metadata).toMatchObject({
      status: { privacyStatus: 'private', publishAt: startAt },
    });
  });

  it('uploads a row that is not PUBLIC without a time', async () => {
    await publishJob({ startAt: inMinutes(60), gapMinutes: 30 });
    await setVisibility(0, 'UNLISTED');

    await world.tick();

    expect(world.google.sessions[0]?.metadata['status']).not.toHaveProperty('publishAt');
    expect(world.google.sessions[0]?.metadata).toMatchObject({
      status: { privacyStatus: 'unlisted' },
    });
  });
});

describe('uploading a scheduled clip', () => {
  it('sends it private with its time and keeps showing PUBLIC', async () => {
    const startAt = inMinutes(60);
    await publishJob({ startAt, gapMinutes: 30 });

    await world.tick();

    expect(world.google.sessions[0]?.metadata).toMatchObject({
      status: { privacyStatus: 'private', publishAt: startAt },
    });
    world.google.videos.set('video-1', { uploadStatus: 'processed', privacyStatus: 'private' });
    await world.tick(new Date(Date.now() + 5 * MINUTE));
    expect(row()).toMatchObject({ visibility: 'PUBLIC' });
  });

  it('spaces a backlog that starts late instead of publishing it at once', async () => {
    await publishJob({ startAt: inMinutes(60), gapMinutes: 30 });
    for (const [index, item] of rows().entries()) {
      item['publishAt'] = new Date(Date.now() - (180 - index * 30) * MINUTE);
    }
    const before = Date.now();

    for (let pass = 0; pass < 3; pass += 1) await world.tick();

    expect(publishAt(0)).toBeGreaterThanOrEqual(before + 15 * MINUTE);
    expect(publishAt(1)).toBe(publishAt(0) + 30 * MINUTE);
    expect(publishAt(2)).toBe(publishAt(1) + 30 * MINUTE);
    expect(world.google.sessions[2]?.metadata).toMatchObject({
      status: { publishAt: (row(2)['publishAt'] as Date).toISOString() },
    });
  });

  it('moves behind what the channel already has scheduled', async () => {
    await publishJob({ startAt: inMinutes(60), gapMinutes: 30 });
    row(0)['publishAt'] = new Date(Date.now() - MINUTE);
    const latest = publishAt(2);

    await world.tick();

    expect(publishAt(0)).toBe(latest + 30 * MINUTE);
  });

  describe('with an old session', () => {
    beforeEach(async () => {
      await publishJob({ startAt: inMinutes(60), gapMinutes: 30 }, 'one', {
        clipIds: [clipIds[0]],
      });
      world.google.fault('chunk', { status: 308 }, { status: 308 }, { status: 308 });
      await world.tick();
      row()['nextAttemptAt'] = null;
      row()['publishAt'] = new Date(Date.now() - MINUTE);
    });

    it('drops it and opens one with the new time', async () => {
      await world.tick();

      expect(world.google.calls('init')).toHaveLength(2);
      expect(world.google.uploadedBytes(1).toString()).toBe('ABCDEFGHIJ');
      expect(publishAt(0)).toBeGreaterThan(Date.now() + 14 * MINUTE);
      expect(row()).toMatchObject({ status: 'PROCESSING', attempts: 2 });
    });

    describe('and the last chunk marked as sent', () => {
      beforeEach(() => {
        row()['bytesSent'] = row()['totalBytes'];
      });

      it('moves to a new session when YouTube answers 308', async () => {
        await world.tick();

        expect(world.google.calls('init')).toHaveLength(2);
        expect(world.google.uploadedBytes(0).toString()).toBe('');
        expect(world.google.uploadedBytes(1).toString()).toBe('ABCDEFGHIJ');
        expect(publishAt(0)).toBeGreaterThan(Date.now() + 14 * MINUTE);
        expect(row()['status']).toBe('PROCESSING');
      });

      it.each([
        ['a gone session', { status: 404 }],
        ['a success without a video id', { status: 200, body: '{}' }],
        ['an unknown refusal', { status: 400 }],
      ])('never opens another session after %s', async (_name, fault) => {
        world.google.fault('query', ...Array.from({ length: 8 }, () => fault));
        const stale = publishAt(0);

        await world.tick();

        expect(world.google.calls('init')).toHaveLength(1);
        expect(publishAt(0)).toBe(stale);
        expect(row()['status']).toBe('OUTCOME_UNKNOWN');
      });

      it('keeps the session when YouTube already holds every byte', async () => {
        const all = { status: 308, headers: { range: 'bytes=0-9' } };
        world.google.fault('query', ...Array.from({ length: 12 }, () => all));
        const stale = publishAt(0);

        await world.tick();

        expect(world.google.calls('init')).toHaveLength(1);
        expect(publishAt(0)).toBe(stale);
      });

      it('keeps the old session while its time still holds', async () => {
        row()['publishAt'] = new Date(Date.now() + 45 * MINUTE);

        await world.tick();

        expect(world.google.calls('init')).toHaveLength(1);
        expect(row()['status']).toBe('PROCESSING');
      });
    });
  });

  it('spaces a backlog of dispatched sessions found incomplete', async () => {
    await publishJob({ startAt: inMinutes(60), gapMinutes: 30 });
    for (let pass = 0; pass < 3; pass += 1) {
      world.google.fault('chunk', { status: 308 }, { status: 308 }, { status: 308 });
      await world.tick();
    }
    for (const [index, item] of rows().entries()) {
      Object.assign(item, {
        bytesSent: item['totalBytes'],
        nextAttemptAt: null,
        publishAt: new Date(Date.now() - (180 - index * 30) * MINUTE),
      });
    }
    const before = Date.now();

    for (let pass = 0; pass < 3; pass += 1) await world.tick();

    expect(publishAt(0)).toBeGreaterThanOrEqual(before + 15 * MINUTE);
    expect(publishAt(1)).toBe(publishAt(0) + 30 * MINUTE);
    expect(publishAt(2)).toBe(publishAt(1) + 30 * MINUTE);
  });
});

// Blocker 3
describe('two requests for one channel', () => {
  const start = () => inMinutes(60);

  function publishOther(startAt: string, key = 'other', accountId = ACCOUNT): Promise<CallResult> {
    return world.call('POST', '/highlights/jobs/job-two/publications', {
      user: ALICE,
      body: world.publishBody(accountId, {
        visibility: 'PUBLIC',
        schedule: { startAt, gapMinutes: 30 },
      }),
      headers: { 'idempotency-key': key },
    });
  }

  const shifted = (iso: string, seconds: number): string =>
    new Date(Date.parse(iso) + seconds * 1000).toISOString();

  beforeEach(() => {
    world.seedJob(ALICE, { id: 'job-two', clips: 2 });
  });

  it.each([0, 59, -59, 1830])(
    'refuses the whole request %i seconds from a pending time',
    async (seconds) => {
      const startAt = start();
      await publishJob({ startAt, gapMinutes: 30 });

      const answer = await publishOther(shifted(startAt, seconds));

      expect([answer.status, answer.body['errorCode']]).toEqual([
        400,
        'HIGHLIGHT_SCHEDULE_TIME_TAKEN',
      ]);
      expect(rows()).toHaveLength(3);
    },
  );

  it('takes a time one minute away, and any time on another channel', async () => {
    const startAt = start();
    await publishJob({ startAt, gapMinutes: 30 });
    world.linkChannel(ALICE, 'UC-second', 'acc-second');

    const near = await publishOther(shifted(startAt, 60));
    const elsewhere = await world.call('POST', `/highlights/jobs/${jobId}/publications`, {
      user: ALICE,
      body: world.publishBody('acc-second', {
        visibility: 'PUBLIC',
        schedule: { startAt, gapMinutes: 30 },
      }),
      headers: { 'idempotency-key': 'second' },
    });

    expect([near.status, elsewhere.status]).toEqual([201, 201]);
  });

  it('keeps a hidden time reserved and frees a cancelled one', async () => {
    const startAt = start();
    await publishJob({ startAt, gapMinutes: 30 }, 'batch', { clipIds: [clipIds[0]] });
    await setVisibility(0, 'PRIVATE');

    const hidden = await publishOther(startAt);
    await world.call('POST', `/highlights/publications/${String(row()['id'])}/cancel`, {
      user: ALICE,
    });
    const freed = await publishOther(startAt);

    expect(hidden.body['errorCode']).toBe('HIGHLIGHT_SCHEDULE_TIME_TAKEN');
    expect(freed.status).toBe(201);
  });

  it('lets only one of two concurrent requests have a time', async () => {
    const startAt = start();
    // The read of the channel's times stays slow, so both requests are inside it together unless
    // the channel's lock holds the second one back.
    const table = world.db.highlightPublication;
    const read = table.findFirst;
    table.findFirst = async (args) => {
      const found = await read(args);
      await new Promise((resolve) => setTimeout(resolve, 100));
      return found;
    };

    const answers = await Promise.all([
      publishJob({ startAt, gapMinutes: 30 }),
      publishOther(startAt),
    ]);

    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 400]);
    expect(new Set(rows().map((item) => item['idempotencyKey'])).size).toBe(1);
  });

  it('answers a concurrent double submit with the same uploads', async () => {
    const schedule = { startAt: start(), gapMinutes: 30 };

    const [first, second] = await Promise.all([publishJob(schedule), publishJob(schedule)]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body).toEqual(first.body);
    expect(rows()).toHaveLength(3);
  });

  it('moves a retried upload whose time was taken meanwhile', async () => {
    const startAt = start();
    await publishJob({ startAt, gapMinutes: 30 }, 'batch', { clipIds: [clipIds[0]] });
    Object.assign(row(), { status: 'FAILED', activeKey: null });
    expect((await publishOther(startAt)).status).toBe(201);

    await world.call('POST', `/highlights/publications/${String(row()['id'])}/retry`, {
      user: ALICE,
      body: {},
    });

    expect(row()['status']).toBe('QUEUED');
    expect(publishAt(0)).toBe(publishAt(2) + 30 * MINUTE);
  });
});
