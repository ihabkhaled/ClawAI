import { beforeEach, describe, expect, it, vi } from 'vitest';

import { EntityNotFoundException } from '../../../../common/errors';
import { AnswerPicturesService } from '../answer-pictures.service';

const MINUTE = 60_000;
const item = { fileId: 'f-1', title: 'A', url: 'https://a.example/', width: 1, height: 1 };

describe('AnswerPicturesService', () => {
  const messages = { findById: vi.fn() };
  const threads = { findById: vi.fn() };
  const repository = { claim: vi.fn(), finish: vi.fn() };
  const manager = { build: vi.fn() };
  const check = { models: vi.fn() };
  const access = { hasPlanFeatureFor: vi.fn() };
  const overrides = new Map<string, unknown>();
  const settings = {
    get: (definition: { key: string; default: unknown }) =>
      overrides.get(definition.key) ?? definition.default,
  };
  const service = new AnswerPicturesService(
    messages as never,
    threads as never,
    repository as never,
    manager as never,
    check as never,
    access as never,
    settings as never,
  );
  const open = async () => service.open({ messageId: 'm-1', userId: 'user-1' });

  function message(
    extra: Record<string, unknown> = {},
    metadata: Record<string, unknown> = {},
  ): void {
    messages.findById.mockResolvedValue({
      id: 'm-1',
      threadId: 't-1',
      role: 'ASSISTANT',
      routingMode: 'AUTO',
      content: 'See [1].',
      createdAt: new Date(),
      metadata: { citations: [{ index: 1, url: 'https://a.example/', title: 'A' }], ...metadata },
      ...extra,
    });
  }

  beforeEach(() => {
    vi.resetAllMocks();
    overrides.clear();
    overrides.set('chat.answerPictures.enabled', true);
    message();
    threads.findById.mockResolvedValue({ id: 't-1', userId: 'user-1', routingMode: 'AUTO' });
    repository.claim.mockResolvedValue(true);
    manager.build.mockResolvedValue(undefined);
    check.models.mockResolvedValue([{ provider: 'GEMINI', model: 'flash' }]);
    access.hasPlanFeatureFor.mockResolvedValue(true);
  });

  it('ships switched off', () => {
    overrides.clear();
    expect(service.publicSettings()).toEqual({
      enabled: false,
      windowMinutes: 60,
      workMaxSeconds: 180,
    });
  });

  it('starts the work once and answers without waiting for it', async () => {
    manager.build.mockReturnValue(new Promise(() => {}));

    await expect(open()).resolves.toEqual({ state: 'WORKING', items: [] });
    const [job] = manager.build.mock.calls[0] as [{ token: string }];
    expect(job).toMatchObject({
      messageId: 'm-1',
      userId: 'user-1',
      sources: [{ url: 'https://a.example/', title: 'A' }],
    });
    expect(repository.claim).toHaveBeenCalledWith(
      'm-1',
      job.token,
      expect.any(Number),
      expect.any(Number),
    );
  });

  it('starts nothing when another tab or replica holds the claim', async () => {
    repository.claim.mockResolvedValue(false);

    await expect(open()).resolves.toEqual({ state: 'WORKING', items: [] });
    expect(manager.build).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing message', () => messages.findById.mockResolvedValue(null)],
    [
      "someone else's message",
      () =>
        threads.findById.mockResolvedValue({ id: 't-1', userId: 'user-2', routingMode: 'AUTO' }),
    ],
  ])('gives the same not-found answer for %s', async (_label, arrange) => {
    arrange();
    await expect(open()).rejects.toBeInstanceOf(EntityNotFoundException);
    expect(repository.claim).not.toHaveBeenCalled();
  });

  it.each<[string, () => void]>([
    ['the switch is off', () => overrides.set('chat.answerPictures.enabled', false)],
    [
      'the chat is local only',
      () => threads.findById.mockResolvedValue({ userId: 'user-1', routingMode: 'LOCAL_ONLY' }),
    ],
    ['the turn was local only', () => message({ routingMode: 'LOCAL_ONLY' })],
    [
      'the answer is older than the window',
      () => message({ createdAt: new Date(Date.now() - 61 * MINUTE) }),
    ],
    ['it is the user message', () => message({ role: 'USER' })],
    ['the answer used no pages', () => message({}, { citations: [] })],
    ['the plan has no helper vision', () => access.hasPlanFeatureFor.mockResolvedValue(false)],
    [
      'the plan cannot be read',
      () => access.hasPlanFeatureFor.mockRejectedValue(new Error('auth down')),
    ],
    ['no helper model can see', () => check.models.mockResolvedValue([])],
  ])('fetches and pays nothing when %s', async (_label, arrange) => {
    arrange();
    await expect(open()).resolves.toEqual({ state: 'NONE', items: [] });
    expect(repository.claim).not.toHaveBeenCalled();
    expect(manager.build).not.toHaveBeenCalled();
  });

  it('hands out finished cards of any age, and hides them when switched off', async () => {
    const old = { createdAt: new Date(0) };
    message(old, { answerPictures: { state: 'READY', items: [item] } });
    await expect(open()).resolves.toEqual({ state: 'READY', items: [item] });

    overrides.set('chat.answerPictures.enabled', false);
    await expect(open()).resolves.toEqual({ state: 'NONE', items: [] });
  });

  it('never looks twice at an answer without pictures', async () => {
    message({}, { answerPictures: { state: 'NONE' } });
    await expect(open()).resolves.toEqual({ state: 'NONE', items: [] });
    expect(repository.claim).not.toHaveBeenCalled();
  });

  it.each([
    [10, 0],
    [600, 1],
  ])('takes over a run started %i seconds ago %i times', async (ageSeconds, times) => {
    message(
      {},
      {
        answerPictures: {
          state: 'WORKING',
          token: 'x',
          startedAtMs: Date.now() - ageSeconds * 1000,
        },
      },
    );
    await expect(open()).resolves.toEqual({ state: 'WORKING', items: [] });
    expect(repository.claim).toHaveBeenCalledTimes(times);
  });
});
