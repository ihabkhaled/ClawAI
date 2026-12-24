import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { FileErrorCode, FileLossNote } from '@claw/shared-types';
import { vi } from 'vitest';

import { httpPost } from '../../../common/utilities';
import { FILE_GENERATION_SETTINGS } from '../constants/file-generation.settings';
import { FileJobError } from '../errors/file-job.error';
import { FileExecutionManager } from '../managers/file-execution.manager';
import { FileGenerationRepository } from '../repositories/file-generation.repository';
import { FileGenerationEventsService } from '../services/file-generation-events.service';
import { FileGenerationService } from '../services/file-generation.service';
import { FakeFileGenerationRepository } from './support-fake-queue.repository';

vi.mock('../managers/file-execution.manager');
vi.mock('../../../common/utilities', () => ({
  httpPost: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test',
}));

const post = vi.mocked(httpPost);
const HOUR = 3_600_000;
/** Building and saving: the whole time a file may take. */
const FILE_LIMIT_MS =
  (FILE_GENERATION_SETTINGS.maxJobSeconds.default +
    FILE_GENERATION_SETTINGS.storeWaitSeconds.default) *
  1000;

const params = (overrides: Record<string, unknown> = {}) => ({
  userId: 'u1',
  prompt: 'pdf',
  content: 'plain words',
  format: 'TXT' as const,
  provider: 'GEMINI',
  model: 'm',
  reservationId: 'res-1',
  ...overrides,
});

function build(
  overrides: Record<string, unknown> = {},
  values: Record<string, unknown> = {},
  repo = new FakeFileGenerationRepository(),
) {
  const exec = {
    convert: vi.fn().mockResolvedValue(Buffer.from('plain words')),
    storeFile: vi.fn().mockResolvedValue('file-1'),
    deleteStoredFile: vi.fn().mockResolvedValue(undefined),
    generateFilename: vi.fn().mockReturnValue('generated.txt'),
    ...overrides,
  };
  const events = { publish: vi.fn() };
  const reader = {
    get: (definition: { key: string; default: unknown }) =>
      values[definition.key] ?? definition.default,
  };
  const service = new FileGenerationService(
    repo as never,
    exec as never,
    events as never,
    { publish: vi.fn().mockResolvedValue(undefined) } as never,
    reader as never,
  );
  return { service, repo, exec, events };
}

const statusOf = (repo: FakeFileGenerationRepository, id: string) => repo.rows.get(id)?.status;
const settled = () =>
  post.mock.calls
    .filter(([url]) => url.endsWith('/features/settle'))
    .map(([, body]) => body as { reservationId: string; outcome: string });

async function finished(repo: FakeFileGenerationRepository, id: string): Promise<void> {
  await vi.waitFor(() => expect(['COMPLETED', 'FAILED']).toContain(statusOf(repo, id)));
}

beforeEach(() => {
  post.mockReset();
  post.mockResolvedValue(undefined as never);
});

describe('file generation queue', () => {
  it('consumes the allowance only once the file is verified and stored', async () => {
    const { service, repo } = build();

    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);

    expect(statusOf(repo, record.id)).toBe('COMPLETED');
    await vi.waitFor(() =>
      expect(settled()).toEqual([{ reservationId: 'res-1', outcome: 'CONSUME' }]),
    );
  });

  it.each([
    [
      'conversion throws',
      { convert: vi.fn().mockRejectedValue(new Error('x')) },
      'CONVERSION_FAILURE',
    ],
    ['output is empty', { convert: vi.fn().mockResolvedValue(Buffer.alloc(0)) }, 'VERIFY_FAILED'],
    [
      'storage fails',
      { storeFile: vi.fn().mockRejectedValue(new Error('down')) },
      'CONVERSION_FAILURE',
    ],
  ])('releases it when %s, saying how it ended (ADR-319)', async (_name, overrides, code) => {
    const { service, repo } = build(overrides);

    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);

    expect(statusOf(repo, record.id)).toBe('FAILED');
    await vi.waitFor(() =>
      expect(settled()).toEqual([{ reservationId: 'res-1', outcome: 'RELEASE', code }]),
    );
    expect(repo.rows.get(record.id)?.assets).toHaveLength(0);
  });

  // If this service dies before it writes the file's id down, file-service still removes the bytes.
  it('stores the bytes with the end time the file itself has', async () => {
    const { service, repo, exec } = build();

    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);

    const { expiresAt } = exec.storeFile.mock.calls[0]?.[0] as { expiresAt: Date };
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(repo.rows.get(record.id)?.assets[0]).toMatchObject({ expiresAt });
  });

  it('reports a file that does not open as VERIFY_FAILED and never stores it', async () => {
    const { service, repo, exec } = build({
      convert: vi.fn().mockResolvedValue(Buffer.from('not a pdf')),
    });

    const record = await service.enqueueGeneration(params({ format: 'PDF' }));
    await finished(repo, record.id);

    expect(repo.rows.get(record.id)?.['errorCode']).toBe('VERIFY_FAILED');
    expect(exec.storeFile).not.toHaveBeenCalled();
  });

  it('keeps a failed settle pending and settles it on the next sweep', async () => {
    post.mockRejectedValueOnce(new Error('auth down'));
    const { service, repo } = build();
    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));

    await service['queue'].sweep();

    expect(await repo.findPendingReservations(record.id)).toEqual([]);
    expect(settled().at(-1)).toEqual({ reservationId: 'res-1', outcome: 'CONSUME' });
  });

  it('runs no more than the concurrency limit, then drains the queue', async () => {
    const releases: Array<() => void> = [];
    const convert = vi.fn(
      () =>
        new Promise<Buffer>((resolve) => {
          releases.push(() => resolve(Buffer.from('ok')));
        }),
    );
    const { service, repo } = build({ convert }, { 'filegen.maxConcurrentJobs': 1 });

    const first = await service.enqueueGeneration(params());
    const second = await service.enqueueGeneration(params({ reservationId: 'res-2' }));
    await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(1));
    expect(statusOf(repo, second.id)).toBe('QUEUED');

    releases[0]?.();
    await finished(repo, first.id);
    await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(2));
    releases[1]?.();
    await finished(repo, second.id);
  });

  it('refuses an export from a user who has too many files in flight, and only that user', async () => {
    const convert = vi.fn(() => new Promise<Buffer>(() => {}));
    const { service } = build({ convert }, { 'filegen.maxActiveJobsPerUser': 1 });
    const text = { content: 'plain words', format: 'TXT' as const };
    await service.exportForUser('u1', text);

    await expect(service.exportForUser('u1', text)).rejects.toMatchObject({
      code: 'FILE_GENERATION_BUSY',
    });
    await expect(service.exportForUser('u2', text)).resolves.toBeDefined();
  });

  it('queues a file whose text is already written and paid for, however many are in flight', async () => {
    const convert = vi.fn(() => new Promise<Buffer>(() => {}));
    const { service, repo } = build(
      { convert },
      { 'filegen.maxActiveJobsPerUser': 1, 'filegen.maxConcurrentJobs': 1 },
    );
    await service.enqueueGeneration(params());

    const second = await service.enqueueGeneration(params({ reservationId: 'res-2' }));

    expect(statusOf(repo, second.id)).toBe('QUEUED');
    expect(repo.rows.get(second.id)?.['content']).toBe('plain words');
    expect(settled()).toEqual([]);
  });

  it('fails a job past its time limit and discards what it stores afterwards', async () => {
    vi.useFakeTimers();
    let finish: (id: string) => void = () => {};
    const storeFile = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const { service, repo, exec } = build({ storeFile });

    const record = await service.enqueueGeneration(params());
    await vi.advanceTimersByTimeAsync(FILE_LIMIT_MS + 1);
    expect(repo.rows.get(record.id)?.['errorCode']).toBe('TIMEOUT');

    finish('late-file');
    await vi.advanceTimersByTimeAsync(1);
    expect(exec.deleteStoredFile).toHaveBeenCalledWith('late-file', 'u1');
    expect(repo.rows.get(record.id)?.assets).toHaveLength(0);
    expect(statusOf(repo, record.id)).toBe('FAILED');
    expect(settled()).toEqual([{ reservationId: 'res-1', outcome: 'RELEASE', code: 'TIMEOUT' }]);
    vi.useRealTimers();
  });

  it('restarts a job its worker dropped, then gives up and releases', async () => {
    const { service, repo } = build({}, { 'filegen.maxConcurrentJobs': 1 });
    const row = await repo.create({ userId: 'u1', format: 'TXT', content: 'x' });
    await repo.createEvent({
      generationId: row.id,
      payloadJson: { reservationId: 'res-9', pending: true },
    });
    const abandon = () =>
      Object.assign(repo.rows.get(row.id) ?? {}, {
        status: 'CONVERTING',
        updatedAt: new Date(Date.now() - HOUR),
      });

    abandon();
    await service['queue'].sweep();
    expect(statusOf(repo, row.id)).toBe('QUEUED');

    abandon();
    await service['queue'].sweep();
    expect(repo.rows.get(row.id)?.['errorCode']).toBe('TIMEOUT');
    expect(settled()).toEqual([{ reservationId: 'res-9', outcome: 'RELEASE', code: 'TIMEOUT' }]);
  });

  it('hands a running job back when the server stops, and the next server finishes it', async () => {
    let finish: (buffer: Buffer) => void = () => {};
    const convert = vi.fn(
      () =>
        new Promise<Buffer>((resolve) => {
          finish = resolve;
        }),
    );
    const { service, repo, exec } = build({ convert });
    const { id } = await service.enqueueGeneration(params());
    await vi.waitFor(() => expect(convert).toHaveBeenCalled());

    await service.onModuleDestroy();
    expect(repo.rows.get(id)).toMatchObject({ status: 'QUEUED', startedAt: null });

    const next = build({}, {}, repo);
    await next.service['queue'].pump();
    await finished(repo, id);
    finish(Buffer.from('late'));
    await vi.waitFor(() => expect(settled()).toHaveLength(1));

    expect(statusOf(repo, id)).toBe('COMPLETED');
    expect(repo.rows.get(id)?.assets).toHaveLength(1);
    expect(exec.storeFile).not.toHaveBeenCalled();
    // A planned stop is not a crash: it does not use up an attempt.
    expect(await repo.countFlaggedEvents(id, 'requeued')).toBe(0);
  });

  it('starts no job once the server is stopping', async () => {
    const { service, repo, exec } = build();
    await service.onModuleDestroy();

    const { id } = await service.enqueueGeneration(params());
    await service['queue'].pump();

    expect(statusOf(repo, id)).toBe('QUEUED');
    expect(exec.convert).not.toHaveBeenCalled();
  });

  it('writes the job and its hold in one step, so a job never runs without the hold', async () => {
    const { service, repo } = build();
    vi.spyOn(service['queue'], 'pump').mockResolvedValue(undefined);
    vi.spyOn(repo, 'createEvent').mockRejectedValue(new Error('database blip'));

    const { id } = await service.enqueueGeneration(params());

    expect(await repo.findPendingReservations(id)).toMatchObject([{ reservationId: 'res-1' }]);
  });

  it('leaves a job that is still moving alone, and fails one that waited too long', async () => {
    const { service, repo } = build();
    const live = await repo.create({ userId: 'u1' });
    Object.assign(repo.rows.get(live.id) ?? {}, { status: 'CONVERTING' });
    const old = await repo.create({ userId: 'u1' });
    Object.assign(repo.rows.get(old.id) ?? {}, { updatedAt: new Date(Date.now() - HOUR) });

    await service['queue'].sweep();

    expect(statusOf(repo, live.id)).toBe('CONVERTING');
    expect(statusOf(repo, old.id)).toBe('FAILED');
  });
});

describe('kinds in the queue', () => {
  const kindParams = (kind: string, format: string) => ({
    ...params({ kind, format, content: '{"title":"Team calendar"}' }),
    ...(kind === 'TRANSLATION' ? { targetLanguage: 'ar' } : {}),
  });

  function hold(service: FileGenerationService): string[] {
    const started: string[] = [];
    vi.spyOn(service['queue']['runner'], 'run').mockImplementation(async (id: string) => {
      started.push(id);
      return new Promise<void>(() => {});
    });
    return started;
  }

  it('stores the kind, the options and the title of the spec', async () => {
    const { service, repo } = build();
    hold(service);

    const { id } = await service.enqueueGeneration(kindParams('NICHE', 'ICS') as never);

    expect(repo.rows.get(id)).toMatchObject({
      kind: 'NICHE',
      renderOptions: { contentFormat: 'json' },
      title: 'Team calendar',
      filename: 'Team calendar.ics',
    });
  });

  it('gives translations their own slots, so they never hold up files', async () => {
    const { service } = build(
      {},
      { 'filegen.maxConcurrentJobs': 1, 'doctranslate.maxConcurrentJobs': 1 },
    );
    const started = hold(service);
    const translation = kindParams('TRANSLATION', 'DOCX') as object;

    const first = await service.enqueueGeneration(translation as never);
    await service.enqueueGeneration({ ...translation, reservationId: 'res-2' } as never);
    const file = await service.enqueueGeneration(params({ reservationId: 'res-3' }));

    await vi.waitFor(() => expect(started).toEqual([first.id, file.id]));
    await service['queue'].pump();
    expect(started).toHaveLength(2);
  });

  it('keeps a second picture waiting and starts the document behind it', async () => {
    const { service, repo } = build(
      {},
      { 'filegen.maxConcurrentJobs': 2, 'visuals.maxConcurrentRenders': 1 },
    );
    const started = hold(service);
    const picture = kindParams('VISUAL', 'PNG') as object;

    const first = await service.enqueueGeneration(picture as never);
    const second = await service.enqueueGeneration({
      ...picture,
      reservationId: 'res-2',
    } as never);
    const file = await service.enqueueGeneration(params({ reservationId: 'res-3' }));

    await vi.waitFor(() => expect(started).toEqual([first.id, file.id]));
    await service['queue'].pump();
    expect(statusOf(repo, second.id)).toBe('QUEUED');
  });

  it('lets a translation run past the limit of a file before it counts as stuck', async () => {
    const { service, repo } = build();
    const grace = FILE_GENERATION_SETTINGS.stuckJobGraceSeconds.default * 1000;
    const pastFileLimit = FILE_LIMIT_MS + grace + 1000;
    const abandoned = async (kind: string): Promise<string> => {
      const row = await repo.create({ userId: 'u1', kind });
      Object.assign(repo.rows.get(row.id) ?? {}, {
        status: 'CONVERTING',
        updatedAt: new Date(Date.now() - pastFileLimit),
      });
      return row.id;
    };
    const translation = await abandoned('TRANSLATION');
    const file = await abandoned('DOCUMENT');

    await service['queue'].sweep();

    expect(statusOf(repo, translation)).toBe('CONVERTING');
    expect(statusOf(repo, file)).toBe('QUEUED');
  });

  it('keeps what a renderer says about the file, and never sends the options out', async () => {
    const { service, repo, events } = build();
    vi.spyOn(service['queue']['runner']['renderer'], 'render').mockResolvedValue({
      buffer: Buffer.from('BEGIN:VCALENDAR'),
      lossNotes: [FileLossNote.FORMATTING],
      info: { notes: ['EVENT_MOVED'] },
    });

    const { id } = await service.enqueueGeneration(kindParams('NICHE', 'ICS') as never);
    await finished(repo, id);

    expect(repo.rows.get(id)).toMatchObject({
      status: 'COMPLETED',
      lossNotes: [FileLossNote.FORMATTING],
      resultInfo: { notes: ['EVENT_MOVED'] },
    });
    await vi.waitFor(() =>
      expect(events.publish).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'COMPLETED', lossNotes: [FileLossNote.FORMATTING] }),
      ),
    );
    expect(await service.getViewForUser(id, 'u1')).not.toHaveProperty('renderOptions');
  });

  it('stores the code and the numbers of a refusal', async () => {
    const { service, repo } = build();
    vi.spyOn(service['queue']['runner']['renderer'], 'render').mockRejectedValue(
      new FileJobError(FileErrorCode.LIMIT_EXCEEDED, { limit: 5, got: 9 }),
    );

    const { id } = await service.enqueueGeneration(kindParams('NICHE', 'ICS') as never);
    await finished(repo, id);

    expect(repo.rows.get(id)).toMatchObject({
      errorCode: 'LIMIT_EXCEEDED',
      errorParams: { limit: 5, got: 9 },
    });
  });

  it('stops the renderer when the job runs out of time', async () => {
    vi.useFakeTimers();
    const { service, repo } = build();
    let signal: AbortSignal | undefined;
    vi.spyOn(service['queue']['runner']['renderer'], 'render').mockImplementation(
      async (_job, _attempt, given) => {
        signal = given;
        return new Promise<never>(() => {});
      },
    );

    const { id } = await service.enqueueGeneration(kindParams('NICHE', 'ICS') as never);
    await vi.advanceTimersByTimeAsync(FILE_GENERATION_SETTINGS.maxJobSeconds.default * 1000 + 1);

    expect(repo.rows.get(id)?.['errorCode']).toBe('TIMEOUT');
    expect(signal?.aborted).toBe(true);
    vi.useRealTimers();
  });

  it('rebuilds a file made from a source for free, but never a translation', async () => {
    const { service, repo } = build();
    hold(service);
    const delivered = async (kind: string): Promise<string> => {
      const renderOptions = { sourceFileId: 'f1' };
      const row = await repo.create({ userId: 'u1', kind, content: '', renderOptions });
      Object.assign(repo.rows.get(row.id) ?? {}, { status: 'COMPLETED', assets: [{ id: 'a' }] });
      return row.id;
    };

    await expect(service.rebuildForUser(await delivered('NICHE'), 'u1')).resolves.toBeDefined();
    await expect(
      service.rebuildForUser(await delivered('TRANSLATION'), 'u1'),
    ).rejects.toMatchObject({ code: 'FILE_CONTENT_UNAVAILABLE' });
  });
});

describe('retry guard', () => {
  const failing = { convert: vi.fn().mockRejectedValue(new Error('x')) };

  it('refuses to re-run a finished or running job', async () => {
    const { service, repo } = build();
    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);

    await expect(service.retryGenerationForUser(record.id, 'u1')).rejects.toMatchObject({
      code: 'FILE_GENERATION_NOT_RETRYABLE',
    });
    await expect(service.retryGenerationForUser(record.id, 'intruder')).rejects.toMatchObject({
      code: 'FILE_GENERATION_NOT_FOUND',
    });
  });

  it('takes the allowance again, and stops after the retry limit', async () => {
    post.mockImplementation(async (url) =>
      url.endsWith('/reserve') ? ({ allowed: true, reservationId: 'res-2' } as never) : undefined!,
    );
    const { service, repo } = build(failing, { 'filegen.maxRetries': 1 });
    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);

    await service.retryGenerationForUser(record.id, 'u1');
    await finished(repo, record.id);
    await vi.waitFor(() =>
      expect(settled()).toContainEqual(
        expect.objectContaining({ reservationId: 'res-2', outcome: 'RELEASE' }),
      ),
    );

    await expect(service.retryGenerationForUser(record.id, 'u1')).rejects.toMatchObject({
      code: 'FILE_RETRY_LIMIT',
    });
  });

  it('refuses a retry when the allowance is used up, and leaves the job failed', async () => {
    post.mockImplementation(async (url) =>
      url.endsWith('/reserve')
        ? ({ allowed: false, reason: 'LIMIT', used: 15, limit: 15 } as never)
        : (undefined as never),
    );
    const { service, repo } = build(failing);
    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);

    await expect(service.retryGenerationForUser(record.id, 'u1')).rejects.toMatchObject({
      code: 'FILE_ALLOWANCE_EXHAUSTED',
      response: { details: { used: 15, limit: 15 } },
    });
    expect(statusOf(repo, record.id)).toBe('FAILED');
  });

  it('says which window a refused retry ran into, so "failed too often" is not "used up today"', async () => {
    post.mockImplementation(async (url) =>
      url.endsWith('/reserve')
        ? ({ allowed: false, used: 30, limit: 30, window: 'HOUR' } as never)
        : (undefined as never),
    );
    const { service, repo } = build(failing);
    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);

    await expect(service.retryGenerationForUser(record.id, 'u1')).rejects.toMatchObject({
      code: 'FILE_ALLOWANCE_EXHAUSTED',
      response: { details: { used: 30, limit: 30, window: 'HOUR' } },
    });
  });

  /** The auth service: same-key reserves return one hold, and only a RESERVED hold can be settled. */
  function fakeAuth() {
    const holds = new Map<string, string>();
    const auth = {
      down: false,
      holds,
      consumed: () => [...holds.values()].filter((state) => state === 'CONSUME').length,
    };
    post.mockImplementation(async (url, body) => {
      if (auth.down) {
        throw new Error('auth down');
      }
      const input = body as { requestId: string; reservationId: string; outcome: string };
      if (url.endsWith('/reserve')) {
        const id = `hold:${input.requestId}`;
        const state = holds.get(id);
        const existing = state === 'CONSUME' ? 'CONSUMED' : state;
        if (existing === 'CONSUMED' || existing === 'RESERVED') {
          return { allowed: true, reservationId: id, existing } as never;
        }
        holds.set(id, 'RESERVED');
        return { allowed: true, reservationId: id, existing: null } as never;
      }
      const held = holds.get(input.reservationId) === 'RESERVED';
      if (held) {
        holds.set(input.reservationId, input.outcome);
      }
      return { settled: held } as never;
    });
    return auth;
  }

  async function failedWithoutRelease() {
    const auth = fakeAuth();
    auth.holds.set('res-1', 'RESERVED');
    const convert = vi.fn().mockRejectedValueOnce(new Error('x'));
    convert.mockResolvedValue(Buffer.from('plain words'));
    const built = build({ convert });
    auth.down = true;
    const record = await built.service.enqueueGeneration(params());
    await finished(built.repo, record.id);
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    return { ...built, auth, id: record.id };
  }

  const settledAll = (repo: FakeFileGenerationRepository, id: string) =>
    vi.waitFor(async () => expect(await repo.findPendingReservations(id)).toEqual([]));

  it('takes one slot for one file when the failed attempt could not be released', async () => {
    const { service, repo, auth, id } = await failedWithoutRelease();
    auth.down = false;

    await service.retryGenerationForUser(id, 'u1');
    await vi.waitFor(() => expect(statusOf(repo, id)).toBe('COMPLETED'));
    await settledAll(repo, id);

    expect(auth.holds.get('res-1')).toBe('RELEASE');
    expect(auth.consumed()).toBe(1);
  });

  it('carries the old hold into the retry while auth is still down', async () => {
    const { service, repo, auth, id } = await failedWithoutRelease();

    await service.retryGenerationForUser(id, 'u1');
    await vi.waitFor(() => expect(statusOf(repo, id)).toBe('COMPLETED'));
    auth.down = false;
    await service['queue'].sweep();

    expect(auth.holds).toEqual(new Map([['res-1', 'CONSUME']]));
  });

  it('charges once when a completed job is left with several holds and auth fails midway', async () => {
    const auth = fakeAuth();
    const { service, repo } = build();
    const row = await repo.create({ userId: 'u1' });
    Object.assign(repo.rows.get(row.id) ?? {}, { status: 'COMPLETED' });
    for (const reservationId of ['a', 'b', 'c', 'c']) {
      auth.holds.set(reservationId, 'RESERVED');
      await repo.createEvent({
        generationId: row.id,
        payloadJson: { reservationId, pending: true },
      });
    }
    let calls = 0;
    const answer = post.getMockImplementation();
    post.mockImplementation(async (...args) => {
      calls += 1;
      if (calls % 2 === 0) {
        throw new Error('auth flaps');
      }
      return answer?.(...args) as never;
    });

    for (let sweep = 0; sweep < 5; sweep += 1) {
      await service['queue'].sweep();
    }

    expect(auth.consumed()).toBe(1);
    expect([...auth.holds.values()].filter((state) => state === 'RELEASE')).toHaveLength(2);
    expect(await repo.findPendingReservations(row.id)).toEqual([]);
  });

  it('charges once for a double click', async () => {
    const { service, repo, auth, id } = await failedWithoutRelease();
    auth.down = false;

    const clicks = await Promise.allSettled([
      service.retryGenerationForUser(id, 'u1'),
      service.retryGenerationForUser(id, 'u1'),
    ]);
    await vi.waitFor(() => expect(statusOf(repo, id)).toBe('COMPLETED'));
    await service['queue'].sweep();
    await settledAll(repo, id);

    expect(clicks.filter((click) => click.status === 'fulfilled')).toHaveLength(1);
    expect(auth.consumed()).toBe(1);
    expect([...auth.holds.values()]).not.toContain('RESERVED');
  });

  it('gives back the hold of a second click that loses to a job already delivered', async () => {
    const { service, repo, auth, id } = await failedWithoutRelease();
    auth.down = false;
    // The second click read FAILED, then stalled while the first click's run was delivered.
    vi.spyOn(repo, 'requeue').mockImplementation(async () => {
      Object.assign(repo.rows.get(id) ?? {}, { status: 'COMPLETED' });
      return false;
    });

    await expect(service.retryGenerationForUser(id, 'u1')).rejects.toMatchObject({
      code: 'FILE_GENERATION_NOT_RETRYABLE',
    });
    await service['queue'].sweep();

    expect(auth.consumed()).toBe(0);
    expect([...auth.holds.values()]).not.toContain('RESERVED');
  });

  it('keeps the slot of a retry when a sweep passes before the job is queued again', async () => {
    const { service, repo, auth, id } = await failedWithoutRelease();
    auth.down = false;
    const requeue = repo.requeue.bind(repo);
    vi.spyOn(repo, 'requeue').mockImplementation(async (...args) => {
      await service['queue'].sweep();
      return requeue(...args);
    });

    await service.retryGenerationForUser(id, 'u1');
    await vi.waitFor(() => expect(statusOf(repo, id)).toBe('COMPLETED'));
    await settledAll(repo, id);

    expect(auth.holds.get(`hold:file:${id}:retry:1`)).toBe('CONSUME');
  });

  it('gives the slot back when the job could not be queued again', async () => {
    const { service, repo, auth, id } = await failedWithoutRelease();
    auth.down = false;
    vi.spyOn(repo, 'requeue').mockRejectedValue(new Error('database down'));

    await expect(service.retryGenerationForUser(id, 'u1')).rejects.toThrow('database down');

    expect([...auth.holds.values()]).not.toContain('RESERVED');
    expect(auth.consumed()).toBe(0);
  });

  it('runs a retry auth has already counted without holding it again', async () => {
    const { service, repo, auth, id } = await failedWithoutRelease();
    auth.down = false;
    auth.holds.set(`hold:file:${id}:retry:1`, 'CONSUME');
    const warn = vi.spyOn(Logger.prototype, 'warn');

    await service.retryGenerationForUser(id, 'u1');
    await vi.waitFor(() => expect(statusOf(repo, id)).toBe('COMPLETED'));

    expect(await repo.findPendingReservations(id)).toEqual([]);
    expect(auth.consumed()).toBe(1);
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('not counted'));
  });

  it('says so when a delivered file had no slot left to count', async () => {
    const auth = fakeAuth();
    auth.holds.set('res-1', 'RELEASE');
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const { service, repo } = build();

    const { id } = await service.enqueueGeneration(params());
    await finished(repo, id);
    await settledAll(repo, id);

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not counted'));
    expect(statusOf(repo, id)).toBe('COMPLETED');
  });

  /** Delivered while auth was down, then rebuilt from the kept text, and that rebuild failed. */
  async function failedRebuild() {
    const auth = fakeAuth();
    auth.holds.set('res-1', 'RESERVED');
    const convert = vi.fn().mockResolvedValue(Buffer.from('plain words'));
    const built = build({ convert });
    auth.down = true;
    const { id } = await built.service.enqueueGeneration(params());
    await finished(built.repo, id);
    await vi.waitFor(() => expect(post).toHaveBeenCalled());
    convert.mockRejectedValueOnce(new Error('x'));
    await built.service.rebuildForUser(id, 'u1');
    await vi.waitFor(() => expect(statusOf(built.repo, id)).toBe('FAILED'));
    auth.down = false;
    return { ...built, auth, id };
  }

  it('still counts a delivered file whose later rebuild failed', async () => {
    const { service, repo, auth, id } = await failedRebuild();

    await service['queue'].sweep();
    await settledAll(repo, id);

    expect(auth.holds).toEqual(new Map([['res-1', 'CONSUME']]));
  });

  it('retries a failed rebuild on the slot the file already took', async () => {
    const { service, repo, auth, id } = await failedRebuild();

    await service.retryGenerationForUser(id, 'u1');
    await vi.waitFor(() => expect(statusOf(repo, id)).toBe('COMPLETED'));
    await settledAll(repo, id);

    expect(auth.holds).toEqual(new Map([['res-1', 'CONSUME']]));
  });

  it('does not reserve for a click that arrives once the retry is running', async () => {
    const { service, repo, id } = await failedWithoutRelease();
    const count = repo.countFlaggedEvents.bind(repo);
    vi.spyOn(repo, 'countFlaggedEvents').mockImplementation(async (...args) => {
      // The first click requeues while this one is counting.
      Object.assign(repo.rows.get(id) ?? {}, { status: 'CONVERTING' });
      return count(...args);
    });
    post.mockClear();

    await expect(service.retryGenerationForUser(id, 'u1')).rejects.toMatchObject({
      code: 'FILE_GENERATION_NOT_RETRYABLE',
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('does not rebuild a file that was never delivered', async () => {
    const { service, repo } = build(failing);
    const record = await service.enqueueGeneration(params());
    await finished(repo, record.id);

    await expect(service.rebuildForUser(record.id, 'u1')).rejects.toMatchObject({
      code: 'FILE_GENERATION_NOT_RETRYABLE',
    });
  });
});

describe('dependency injection', () => {
  it('boots with no settings reader and no verifier registered', async () => {
    const module = await Test.createTestingModule({
      providers: [
        FileGenerationService,
        { provide: FileGenerationRepository, useValue: {} },
        { provide: FileExecutionManager, useValue: {} },
        { provide: FileGenerationEventsService, useValue: {} },
        { provide: RabbitMQService, useValue: {} },
      ],
    }).compile();

    expect(module.get(FileGenerationService)).toBeInstanceOf(FileGenerationService);
  });
});
