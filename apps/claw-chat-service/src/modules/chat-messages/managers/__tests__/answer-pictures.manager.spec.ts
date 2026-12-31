import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MediaCapabilityState } from '../../../../common/enums/media-capability-state.enum';
import type { AnswerPicturesJob, PictureCandidate } from '../../types/answer-pictures.types';
import { AnswerPicturesManager } from '../answer-pictures.manager';
import { PictureCheckManager } from '../picture-check.manager';

const job: AnswerPicturesJob = {
  messageId: 'm-1',
  userId: 'user-1',
  token: 'run-1',
  sources: [{ url: 'https://a.example/', title: 'A' }],
};
const model = { provider: 'GEMINI', model: 'flash', maxTokens: 500, timeoutMs: 5_000 };
const candidate = (n: number, extra: Partial<PictureCandidate> = {}): PictureCandidate => ({
  url: `https://site${String(n)}.example/`,
  title: `S${String(n)}`,
  pictureUrl: `https://cdn.example/${String(n)}.jpg`,
  ...extra,
});
const verdicts = (...list: string[]) => ({
  content: JSON.stringify({ pictures: list.map((verdict, at) => ({ n: at + 1, verdict })) }),
});

describe('AnswerPicturesManager with the real check', () => {
  const web = { findOnPages: vi.fn(), read: vi.fn(), store: vi.fn(), allowedAddresses: vi.fn() };
  const repository = { claim: vi.fn(), finish: vi.fn() };
  const execution = { generateOnce: vi.fn() };
  const overrides = new Map<string, unknown>();
  const settings = {
    get: (definition: { key: string; default: unknown }) =>
      overrides.get(definition.key) ?? definition.default,
  };
  const check = new PictureCheckManager({} as never, {} as never, execution as never);
  const manager = new AnswerPicturesManager(
    web as never,
    check,
    repository as never,
    settings as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    overrides.clear();
    web.findOnPages.mockResolvedValue([1, 2, 3].map((n) => candidate(n)));
    web.read.mockImplementation(async (url: string) => ({
      ok: true,
      base64: `bytes-of-${url}`,
      width: 640,
      height: 480,
    }));
    web.allowedAddresses.mockResolvedValue(new Set());
    web.store.mockImplementation(async (_user: string, base64: string) => `file:${base64.at(-5)}`);
    repository.finish.mockResolvedValue(true);
    execution.generateOnce.mockResolvedValue(verdicts('SHOW', 'PROTECTED', 'SHOW'));
  });

  it('keeps only the pictures the model allows, each with its page', async () => {
    await manager.build(job, [model]);

    expect(repository.finish).toHaveBeenCalledExactlyOnceWith('m-1', 'run-1', {
      state: 'READY',
      items: [
        { fileId: 'file:1', title: 'S1', url: 'https://site1.example/', width: 640, height: 480 },
        { fileId: 'file:3', title: 'S3', url: 'https://site3.example/', width: 640, height: 480 },
      ],
    });
    expect(web.store).toHaveBeenCalledTimes(2);
  });

  it('drops a picture whose redirect ended on a site the domain lists refuse', async () => {
    const landings: Record<string, string> = {
      'https://cdn.example/1.jpg': 'https://img.blocked.example/1.jpg',
      'https://cdn.example/2.jpg': 'https://img.fine.example/2.jpg',
    };
    web.read.mockImplementation(async (url: string) => ({
      ok: true,
      base64: `bytes-of-${url}`,
      width: 640,
      height: 480,
      finalUrl: landings[url] ?? url,
    }));
    web.allowedAddresses.mockResolvedValue(new Set(['https://img.fine.example/2.jpg']));
    execution.generateOnce.mockResolvedValue(verdicts('SHOW', 'SHOW'));

    await manager.build(job, [model]);

    expect(web.allowedAddresses).toHaveBeenCalledExactlyOnceWith(
      ['https://img.blocked.example/1.jpg', 'https://img.fine.example/2.jpg'],
      expect.any(Number),
    );
    const [, , stored] = repository.finish.mock.calls[0] as [
      string,
      string,
      { items: Array<{ url: string }> },
    ];
    expect(stored.items.map(({ url }) => url)).toEqual([
      'https://site2.example/',
      'https://site3.example/',
    ]);
  });

  it('asks one model once for all pictures, billed to the user as helper vision', async () => {
    await manager.build(job, [model, { ...model, model: 'second' }]);

    expect(execution.generateOnce).toHaveBeenCalledTimes(1);
    expect(execution.generateOnce.mock.calls[0]?.[0]).toMatchObject({
      userId: 'user-1',
      surface: 'VISION_HELPER',
      workflow: 'picture-check',
      requestId: 'run-1:pictures:0',
      maxTokens: 500,
    });
    const [{ images }] = execution.generateOnce.mock.calls[0] as [{ images: unknown[] }];
    expect(images).toHaveLength(3);
  });

  it('never fetches a stock agency, the same address twice, or more than an admin allows', async () => {
    overrides.set('chat.answerPictures.maxChecked', 2);
    web.findOnPages.mockResolvedValue([
      candidate(1, { pictureUrl: 'https://media.gettyimages.com/1.jpg' }),
      candidate(2, { url: 'https://www.alamy.com/x' }),
      candidate(3),
      candidate(4, { pictureUrl: 'https://cdn.example/3.jpg' }),
      candidate(5),
      candidate(6),
    ]);

    await manager.build(job, [model]);

    expect(web.read.mock.calls.map(([url]) => url as string)).toEqual([
      'https://cdn.example/3.jpg',
      'https://cdn.example/5.jpg',
    ]);
  });

  it('shows one picture served at two addresses once', async () => {
    web.read.mockResolvedValue({ ok: true, base64: 'same1', width: 1, height: 1 });
    await manager.build(job, [model]);

    const [{ images }] = execution.generateOnce.mock.calls[0] as [{ images: unknown[] }];
    expect(images).toHaveLength(1);
  });

  it('caps the cards', async () => {
    overrides.set('chat.answerPictures.maxCards', 1);
    execution.generateOnce.mockResolvedValue(verdicts('SHOW', 'SHOW', 'SHOW'));
    await manager.build(job, [model]);

    expect(web.store).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no page names a picture', () => web.findOnPages.mockResolvedValue([])],
    ['no picture could be copied', () => web.read.mockResolvedValue(null)],
  ])('pays for nothing when %s', async (_label, arrange) => {
    arrange();
    await manager.build(job, [model]);

    expect(execution.generateOnce).not.toHaveBeenCalled();
    expect(repository.finish).toHaveBeenCalledWith('m-1', 'run-1', { state: 'NONE' });
  });

  it('tries the next model only after a failure, under another request id', async () => {
    execution.generateOnce.mockRejectedValueOnce(new Error('provider down'));
    await manager.build(job, [model, { ...model, model: 'second' }]);

    expect(
      execution.generateOnce.mock.calls.map(([call]) => (call as { requestId: string }).requestId),
    ).toEqual(['run-1:pictures:0', 'run-1:pictures:1']);
    expect(repository.finish.mock.calls[0]?.[2]).toMatchObject({ state: 'READY' });
  });

  it('does not pay a second model for a first one that is only slow', async () => {
    execution.generateOnce.mockReturnValue(new Promise(() => {}));
    await manager.build(job, [{ ...model, timeoutMs: 10 }, model]);

    expect(execution.generateOnce).toHaveBeenCalledTimes(1);
    expect(repository.finish).toHaveBeenCalledWith('m-1', 'run-1', { state: 'NONE' });
  });

  it.each([
    ['every model fails', () => execution.generateOnce.mockRejectedValue(new Error('no credit'))],
    [
      'the reply is not a verdict',
      () => execution.generateOnce.mockResolvedValue({ content: 'ok!' }),
    ],
    ['nothing could be stored', () => web.store.mockResolvedValue(null)],
    ['something throws', () => web.findOnPages.mockRejectedValue(new Error('boom'))],
  ])('ends as no pictures when %s', async (_label, arrange) => {
    arrange();
    await manager.build(job, [model]);

    expect(repository.finish).toHaveBeenCalledExactlyOnceWith('m-1', 'run-1', { state: 'NONE' });
  });

  it('never rejects, even when the result cannot be saved', async () => {
    repository.finish.mockRejectedValue(new Error('database down'));
    await expect(manager.build(job, [model])).resolves.toBeUndefined();
  });
});

describe('PictureCheckManager.models', () => {
  it.each([MediaCapabilityState.UNSUPPORTED, MediaCapabilityState.UNKNOWN])(
    'uses no model whose sight is %s',
    async (vision) => {
      const check = new PictureCheckManager(
        { resolve: async () => [{ provider: 'GEMINI', model: 'flash' }] } as never,
        { resolve: async () => ({ vision }) } as never,
        {} as never,
      );
      await expect(check.models()).resolves.toEqual([]);
    },
  );
});
