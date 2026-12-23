// What a job costs when things go wrong around it: a stop, a crash, a retry, two clicks. The real service, queue,
// translator and settlement code; auth-service and the model are scripted behind `httpPost`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FileErrorCode } from '@claw/shared-types';
import { AxiosError, type AxiosResponse } from 'axios';

import { httpPost } from '../../../common/utilities';
import { DocumentTranslator } from '../../document-translation';
import { FileJobError } from '../errors/file-job.error';
import { FileGenerationService } from '../services/file-generation.service';
import { FakeFileGenerationRepository } from './support-fake-queue.repository';

vi.mock('../managers/file-execution.manager');
vi.mock('../../../common/utilities', () => ({
  httpPost: vi.fn(),
  buildInterServiceAuthHeader: () => 'Service test',
}));

const post = vi.mocked(httpPost);
const HOUR = 3_600_000;

type Body = Record<string, unknown>;

/** auth-service's two ledgers and chat's internal generate. */
function world() {
  const state = {
    down: false,
    /** False: an auth-service from before the reasons, which refuses a field it does not know. */
    knowsReasons: true,
    /** File slots by hold id. */
    slots: new Map<string, { feature: string; state: string }>(),
    releases: [] as Body[],
    /** Token reservations by id: still held, or settled with what was used. */
    tokens: new Map<string, { estimate: number; used: number | null }>(),
    finalized: [] as Body[],
    reply: undefined as undefined | (() => Promise<Body>),
    settledReservationIds: undefined as string[] | undefined,
    open: () => [...state.tokens.values()].filter((hold) => hold.used === null).length,
    used: () => [...state.tokens.values()].reduce((sum, hold) => sum + (hold.used ?? 0), 0),
  };
  const settleTokens = (body: Body, used: number): Body => {
    const hold = state.tokens.get(String(body['reservationId']));
    if (hold === undefined || hold.used !== null) return { settled: false };
    hold.used = used;
    return { settled: true };
  };
  const answer = async (url: string, body: Body): Promise<Body> => {
    if (url.endsWith('/chat/generate')) {
      if (state.reply !== undefined) return state.reply();
      const { segments } = JSON.parse(String(body['userPrompt'])) as {
        segments: Array<{ id: string; text: string }>;
      };
      return {
        content: JSON.stringify({
          segments: segments.map(({ id, text }) => ({ id, text: `FR ${text}` })),
        }),
        provider: 'GEMINI',
        model: 'm',
        inputTokens: 10,
        outputTokens: 5,
        settledReservationIds: state.settledReservationIds,
      };
    }
    if (state.down) throw new Error('auth down');
    if (url.endsWith('/features/reserve')) {
      const id = `hold:${String(body['requestId'])}`;
      const known = state.slots.get(id);
      if (known !== undefined && known.state !== 'RELEASE') {
        const existing = known.state === 'CONSUME' ? 'CONSUMED' : 'RESERVED';
        return { allowed: true, reservationId: id, existing };
      }
      state.slots.set(id, { feature: String(body['feature']), state: 'RESERVED' });
      return { allowed: true, reservationId: id, existing: null };
    }
    if (url.endsWith('/features/settle')) {
      if (!state.knowsReasons && 'reason' in body) {
        throw Object.assign(new Error('refused'), {
          isAxiosError: true,
          response: { status: 400 },
        });
      }
      if (body['outcome'] === 'RELEASE') state.releases.push(body);
      const slot = state.slots.get(String(body['reservationId']));
      if (slot?.state !== 'RESERVED') return { settled: false };
      slot.state = String(body['outcome']);
      return { settled: true };
    }
    if (url.endsWith('/quota/reserve')) {
      const id = String(body['requestId']);
      state.tokens.set(id, { estimate: Number(body['estimatedTokens']), used: null });
      return { ok: true, reservationId: id, estimate: body['estimatedTokens'] };
    }
    if (url.endsWith('/quota/finalize')) {
      state.finalized.push(body);
      return settleTokens(body, Number(body['inputTokens']) + Number(body['outputTokens']));
    }
    if (url.endsWith('/quota/release')) return settleTokens(body, 0);
    throw new Error(`unexpected ${url}`);
  };
  post.mockImplementation(async (url, body) => answer(url, body as Body) as never);
  return state;
}

function build(
  repo = new FakeFileGenerationRepository(),
  convert = vi.fn(async () => Buffer.from('plain words')),
) {
  const exec = {
    convert,
    storeFile: vi.fn(async () => 'file-1'),
    deleteStoredFile: vi.fn(async () => {}),
    generateFilename: () => 'generated.txt',
  };
  const service = new FileGenerationService(
    repo as never,
    exec as never,
    { publish: vi.fn() } as never,
    { publish: vi.fn(async () => {}) } as never,
    { get: (definition: { default: unknown }) => definition.default } as never,
  );
  return { service, repo, convert, exec };
}

const request = (extra: Body = {}) =>
  ({
    userId: 'u1',
    prompt: 'make it',
    content: 'plain words',
    format: 'TXT',
    provider: 'GEMINI',
    model: 'm',
    ...extra,
  }) as never;
const translation = (extra: Body = {}) =>
  request({ kind: 'TRANSLATION', targetLanguage: 'fr', content: 'Hello there', ...extra });

const statusOf = (repo: FakeFileGenerationRepository, id: string) => repo.rows.get(id)?.status;
const reaches = (repo: FakeFileGenerationRepository, id: string, status: string) =>
  vi.waitFor(() => expect(statusOf(repo, id)).toBe(status));
const openHolds = (repo: FakeFileGenerationRepository) =>
  repo.events.filter((event) => event.payloadJson?.['tokensOpen'] === true).length;

let auth: ReturnType<typeof world>;
beforeEach(() => {
  auth = world();
});
afterEach(() => vi.restoreAllMocks());

describe('the tokens of a translation', () => {
  /** A job whose model call is open. */
  async function translating(repo = new FakeFileGenerationRepository()) {
    const built = build(repo);
    const called = vi.fn();
    auth.reply = async () => {
      called();
      return new Promise<never>(() => {});
    };
    const { id } = await built.service.enqueueGeneration(translation());
    await vi.waitFor(() => expect(called).toHaveBeenCalled());
    expect(auth.open()).toBe(1);
    return { ...built, id };
  }

  it('a stopping server gives the reservation back before it exits, and the job runs again', async () => {
    const { service, repo, id } = await translating();

    await service.onModuleDestroy();

    expect(statusOf(repo, id)).toBe('QUEUED');
    expect(auth.open()).toBe(0);
    expect(openHolds(repo)).toBe(0);

    auth.reply = undefined;
    await build(repo).service['queue'].pump();
    await reaches(repo, id, 'COMPLETED');
    expect(auth.used()).toBe(15);
    expect(auth.open()).toBe(0);
  });

  it('tokens already spent when the server stops are counted, not given away', async () => {
    const repo = new FakeFileGenerationRepository();
    const { service } = build(repo);
    let calls = 0;
    auth.reply = async () => {
      calls += 1;
      return calls === 1
        ? { content: 'no json', provider: 'GEMINI', model: 'm', inputTokens: 10, outputTokens: 5 }
        : new Promise<never>(() => {});
    };
    await service.enqueueGeneration(translation());
    await vi.waitFor(() => expect(calls).toBe(2));

    await service.onModuleDestroy();

    expect(auth.open()).toBe(0);
    expect(auth.used()).toBe(15);
  });

  it('a crashed server leaves a reservation that the next attempt gives back', async () => {
    const { repo, id } = await translating();
    // The process is gone: nothing of it runs again. The sweep of the next server finds the job.
    auth.reply = undefined;
    Object.assign(repo.rows.get(id) ?? {}, {
      status: 'CONVERTING',
      updatedAt: new Date(Date.now() - HOUR),
    });
    const next = build(repo);
    await next.service['queue'].sweep();
    await next.service['queue'].pump();
    await reaches(repo, id, 'COMPLETED');

    await vi.waitFor(() => expect(auth.open()).toBe(0));
    expect(auth.tokens.size).toBe(2);
    expect(auth.used()).toBe(15);
  });

  it('a job given up on after a crash gives it back too', async () => {
    const { repo, id } = await translating();
    await repo.createEvent({ generationId: id, payloadJson: { requeued: true } });
    Object.assign(repo.rows.get(id) ?? {}, { updatedAt: new Date(Date.now() - HOUR) });

    await build(repo).service['queue'].sweep();

    expect(statusOf(repo, id)).toBe('FAILED');
    expect(auth.open()).toBe(0);
  });

  it('usage that auth could not take is written down and settled by the sweep, once', async () => {
    const { service, repo } = build();
    const original = post.getMockImplementation();
    post.mockImplementation(async (url, body, options) => {
      if (String(url).endsWith('/chat/generate')) auth.down = true;
      return original?.(url, body, options) as never;
    });

    const { id } = await service.enqueueGeneration(translation());
    await reaches(repo, id, 'COMPLETED');
    expect(auth.open()).toBe(1);

    auth.down = false;
    await service['queue'].sweep();
    await service['queue'].sweep();

    expect(auth.open()).toBe(0);
    expect(auth.used()).toBe(15);
    expect(auth.finalized).toHaveLength(1);
  });

  it('names the credit holds that already recorded the calls', async () => {
    auth.settledReservationIds = ['credit-1'];
    const { service, repo } = build();
    const { id } = await service.enqueueGeneration(translation());
    await reaches(repo, id, 'COMPLETED');

    expect(auth.finalized).toMatchObject([{ settledReservationIds: ['credit-1'] }]);
  });
});

describe('a retry holds what the job was made under', () => {
  const failing = () =>
    vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(Buffer.from('ok'));

  it.each([
    ['FILE_TRANSFORM', 'FILE_TRANSFORM'],
    ['FILE_GENERATION', 'FILE_GENERATION'],
    [undefined, 'FILE_GENERATION'],
  ])('sent as %s, retried as %s', async (reservationFeature, feature) => {
    auth.slots.set('res-1', { feature, state: 'RESERVED' });
    const { service, repo } = build(undefined, failing());
    const { id } = await service.enqueueGeneration(
      request({ reservationId: 'res-1', reservationFeature }),
    );
    await reaches(repo, id, 'FAILED');
    await vi.waitFor(() => expect(auth.slots.get('res-1')?.state).toBe('RELEASE'));

    await service.retryGenerationForUser(id, 'u1');
    await reaches(repo, id, 'COMPLETED');

    await vi.waitFor(() =>
      expect(auth.slots.get(`hold:file:${id}:retry:1`)).toEqual({ feature, state: 'CONSUME' }),
    );
  });

  it('a second retry still knows the feature', async () => {
    const convert = vi.fn().mockRejectedValue(new Error('x'));
    const { service, repo } = build(undefined, convert);
    const { id } = await service.enqueueGeneration(
      request({ reservationId: 'res-1', reservationFeature: 'FILE_TRANSFORM' }),
    );
    const retryHolds = async (retry: number): Promise<void> => {
      await reaches(repo, id, 'FAILED');
      await service.retryGenerationForUser(id, 'u1');
      await vi.waitFor(() =>
        expect(auth.slots.get(`hold:file:${id}:retry:${String(retry)}`)?.feature).toBe(
          'FILE_TRANSFORM',
        ),
      );
    };
    await retryHolds(1);
    await retryHolds(2);
  });
});

describe('two retries of one failed file', () => {
  it('the late click never gives back the hold of the one that runs', async () => {
    let finish: (bytes: Buffer) => void = () => {};
    const convert = vi
      .fn()
      .mockRejectedValueOnce(new Error('x'))
      .mockImplementation(async () => new Promise<Buffer>((resolve) => (finish = resolve)));
    auth.slots.set('res-1', { feature: 'FILE_GENERATION', state: 'RESERVED' });
    const { service, repo } = build(undefined, convert);
    const { id } = await service.enqueueGeneration(request({ reservationId: 'res-1' }));
    await reaches(repo, id, 'FAILED');
    await vi.waitFor(() => expect(auth.slots.get('res-1')?.state).toBe('RELEASE'));

    // Click B has read FAILED and waits at its room check while click A requeues the job.
    const count = repo.countActiveByUser.bind(repo);
    let letB: () => void = () => {};
    const stalled = new Promise<void>((resolve) => (letB = resolve));
    const room = vi.spyOn(repo, 'countActiveByUser').mockImplementationOnce(async (user) => {
      await stalled;
      return count(user);
    });
    const clickB = service.retryGenerationForUser(id, 'u1');
    await vi.waitFor(() => expect(room).toHaveBeenCalledTimes(1));
    await service.retryGenerationForUser(id, 'u1');
    letB();
    await expect(clickB).rejects.toMatchObject({ code: 'FILE_GENERATION_NOT_RETRYABLE' });
    finish(Buffer.from('ok'));
    await reaches(repo, id, 'COMPLETED');

    await vi.waitFor(() =>
      expect(auth.slots.get(`hold:file:${id}:retry:1`)?.state).toBe('CONSUME'),
    );
    expect(auth.releases).toHaveLength(1);
  });

  it('a sweep that saw the failed job does not release the hold of the retry', async () => {
    const { service, repo } = build();
    const row = await repo.create({ userId: 'u1', format: 'TXT', content: 'x' });
    Object.assign(repo.rows.get(row.id) ?? {}, { status: 'FAILED' });
    await repo.createEvent({
      generationId: row.id,
      payloadJson: { reservationId: 'old', pending: true },
    });
    auth.slots.set('old', { feature: 'FILE_GENERATION', state: 'RESERVED' });
    auth.slots.set('new', { feature: 'FILE_GENERATION', state: 'RESERVED' });
    const find = repo.findById.bind(repo);
    vi.spyOn(repo, 'findById').mockImplementationOnce(async (id) => {
      const seen = await find(id);
      // The retry is queued right after the sweep read the row.
      repo.rows.get(row.id)!.status = 'QUEUED';
      await repo.createEvent({
        generationId: row.id,
        payloadJson: { reservationId: 'new', pending: true },
      });
      return seen;
    });

    await service['queue'].sweep();

    expect(auth.slots.get('old')?.state).toBe('RELEASE');
    expect(auth.slots.get('new')?.state).toBe('RESERVED');
  });

  it('the slot of a click that queued nothing is handed back, not counted as a failed file', async () => {
    const { service, repo } = build(undefined, vi.fn().mockRejectedValue(new Error('x')));
    const { id } = await service.enqueueGeneration(request({ reservationId: 'res-1' }));
    await reaches(repo, id, 'FAILED');
    vi.spyOn(repo, 'requeue').mockResolvedValue(false);

    await expect(service.retryGenerationForUser(id, 'u1')).rejects.toBeDefined();

    expect(auth.releases.at(-1)).toMatchObject({ reason: 'HANDED_OVER' });
  });
});

describe('a job the server had no room for', () => {
  const old = () => new Date(Date.now() - 24 * HOUR);
  /** A job that waits, under a slot of auth-service. */
  async function waiting() {
    auth.slots.set('res-1', { feature: 'FILE_GENERATION', state: 'RESERVED' });
    const built = build();
    const row = await built.repo.create({ userId: 'u1', format: 'TXT', content: 'x' });
    await built.repo.createEvent({
      generationId: row.id,
      payloadJson: { reservationId: 'res-1', pending: true },
    });
    Object.assign(built.repo.rows.get(row.id) ?? {}, {
      status: 'QUEUED',
      createdAt: old(),
      updatedAt: old(),
    });
    return { ...built, id: row.id };
  }

  it('is not a failed file when its turn never came', async () => {
    const { service, repo, id } = await waiting();

    await service['queue'].sweep();

    expect(statusOf(repo, id)).toBe('FAILED');
    expect(auth.releases).toEqual([
      { reservationId: 'res-1', outcome: 'RELEASE', reason: 'BUSY', code: 'TIMEOUT' },
    ]);
  });

  it('is a failed file when it had already stopped a server and waits again', async () => {
    const { service, repo, id } = await waiting();
    await repo.createEvent({ generationId: id, payloadJson: { requeued: true } });

    await service['queue'].sweep();

    expect(auth.releases).toEqual([
      { reservationId: 'res-1', outcome: 'RELEASE', code: 'TIMEOUT' },
    ]);
  });

  it('is still not one when auth-service answers only later', async () => {
    const { service, repo } = await waiting();
    auth.down = true;
    await service['queue'].sweep();
    expect(auth.releases).toEqual([]);

    auth.down = false;
    await service['queue'].sweep();
    expect(auth.releases).toEqual([
      { reservationId: 'res-1', outcome: 'RELEASE', reason: 'BUSY', code: 'TIMEOUT' },
    ]);
    expect(repo.events.some((event) => event.payloadJson?.['pending'] === true)).toBe(false);
  });

  it('is a failed file when its retry, under the same slot, breaks', async () => {
    const { repo, id, service } = await waiting();
    auth.down = true;
    await service['queue'].sweep();
    // auth-service could not take the slot back, so the retry runs on it, and fails for real.
    const next = build(repo, vi.fn().mockRejectedValue(new Error('x')));
    await next.service.retryGenerationForUser(id, 'u1');
    await reaches(repo, id, 'FAILED');

    auth.down = false;
    await next.service['queue'].sweep();
    expect(auth.releases).toEqual([
      { reservationId: 'res-1', outcome: 'RELEASE', code: 'CONVERSION_FAILURE' },
    ]);
  });

  it('gives the slot back to an auth-service that does not know the reason', async () => {
    const { service } = await waiting();
    auth.knowsReasons = false;

    await service['queue'].sweep();

    expect(auth.slots.get('res-1')?.state).toBe('RELEASE');
    expect(auth.releases).toEqual([{ reservationId: 'res-1', outcome: 'RELEASE' }]);
  });

  it('is not a failed file when the translator has no place, but one that breaks in it is', async () => {
    auth.slots.set('res-1', { feature: 'FILE_GENERATION', state: 'RESERVED' });
    auth.slots.set('res-2', { feature: 'FILE_GENERATION', state: 'RESERVED' });
    const { service, repo } = build();
    const room = vi.spyOn(DocumentTranslator.prototype, 'translate').mockResolvedValueOnce({
      ok: false,
      errorCode: FileErrorCode.BUSY,
      errorParams: { reason: 'BUSY' },
    });
    const { id } = await service.enqueueGeneration(translation({ reservationId: 'res-1' }));
    await reaches(repo, id, 'FAILED');
    await vi.waitFor(() =>
      expect(auth.releases).toEqual([
        { reservationId: 'res-1', outcome: 'RELEASE', reason: 'BUSY', code: 'BUSY' },
      ]),
    );
    room.mockRestore();

    auth.reply = async () => ({
      content: 'no json',
      provider: 'GEMINI',
      model: 'm',
      inputTokens: 1,
      outputTokens: 1,
    });
    const broken = await service.enqueueGeneration(translation({ reservationId: 'res-2' }));
    await reaches(repo, broken.id, 'FAILED');
    await vi.waitFor(() =>
      expect(auth.releases.at(-1)).toEqual({
        reservationId: 'res-2',
        outcome: 'RELEASE',
        code: 'VERIFY_FAILED',
      }),
    );
  });
});

describe('a finished file that could not be scanned', () => {
  it.each([
    ['our scanner never got it', new FileJobError(FileErrorCode.SCANNER_UNAVAILABLE), 'BUSY'],
    [
      'the scanner died on it',
      new AxiosError('HTTP 503', 'ERR_BAD_RESPONSE', undefined, undefined, {
        status: 503,
        data: { reasonCodes: ['antivirus_unavailable'] },
      } as AxiosResponse),
      undefined,
    ],
  ])('is not delivered when %s', async (_name, failure, reason) => {
    auth.slots.set('res-1', { feature: 'FILE_GENERATION', state: 'RESERVED' });
    const { service, repo, exec } = build();
    exec.storeFile.mockRejectedValue(failure);

    const { id } = await service.enqueueGeneration(request({ reservationId: 'res-1' }));
    await reaches(repo, id, 'FAILED');

    await vi.waitFor(() => expect(auth.releases).toHaveLength(1));
    expect(auth.releases[0]?.['reason']).toBe(reason);
    expect(repo.rows.get(id)).toMatchObject({ errorCode: 'SCANNER_UNAVAILABLE' });
  });
});

describe('one reservation, one job', () => {
  it('answers a repeat with the job it already has', async () => {
    const { service, repo } = build();
    const first = await service.enqueueGeneration(request({ reservationId: 'res-1' }));
    const again = await service.enqueueGeneration(request({ reservationId: 'res-1' }));
    expect(again.id).toBe(first.id);
    await reaches(repo, first.id, 'COMPLETED');

    const late = await service.enqueueGeneration(request({ reservationId: 'res-1' }));
    expect(late.id).toBe(first.id);
    expect(repo.rows.size).toBe(1);
    await expect(service.getByReservation('u1', 'res-1')).resolves.toMatchObject({ id: first.id });
    await expect(service.getByReservation('u2', 'res-1')).rejects.toMatchObject({
      code: 'FILE_GENERATION_NOT_FOUND',
    });
  });

  it('makes a new job once the first one failed: its hold was given back and taken again', async () => {
    const { service, repo } = build(undefined, vi.fn().mockRejectedValue(new Error('x')));
    const first = await service.enqueueGeneration(request({ reservationId: 'res-1' }));
    await reaches(repo, first.id, 'FAILED');

    const again = await service.enqueueGeneration(request({ reservationId: 'res-1' }));
    expect(again.id).not.toBe(first.id);
  });
});
