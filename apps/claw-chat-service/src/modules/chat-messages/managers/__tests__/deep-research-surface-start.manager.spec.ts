import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEEP_RESEARCH_SURFACE_REFUSED_CODE } from '../../constants/deep-research.constants';
import { DeepResearchSurfaceKind } from '../../enums/deep-research-surface-kind.enum';
import { derivedId } from '../../utilities/deep-research-derived-id.utility';
import { DeepResearchIdPart } from '../../enums/deep-research-start-kind.enum';
import { DeepResearchSurfaceStartManager } from '../deep-research-surface-start.manager';

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const send = (over: Record<string, unknown> = {}, request: Record<string, unknown> = {}) => ({
  kind: DeepResearchSurfaceKind.CONSENSUS,
  userId: 'u1',
  request: {
    content: 'What changed in the rules?',
    models: [{ provider: 'GEMINI', model: 'm1' }],
    clientRequestId: REQUEST_ID,
    confirmedPaid: true,
    confirmedPriceMicroUsd: 1_000_000,
    ...request,
  },
  topic: 'What changed in the rules?',
  picks: [{ provider: 'GEMINI', model: 'm1' }],
  localOnly: false,
  ...over,
});

describe('DeepResearchSurfaceStartManager', () => {
  const starts = { start: vi.fn() };
  const messages = { findById: vi.fn(), findRecentByThreadId: vi.fn(), create: vi.fn() };
  const threads = { findById: vi.fn(), create: vi.fn(), delete: vi.fn() };
  const preflight = { assertCanRun: vi.fn() };
  let manager: DeepResearchSurfaceStartManager;

  beforeEach(() => {
    vi.clearAllMocks();
    preflight.assertCanRun.mockResolvedValue(undefined);
    messages.findById.mockResolvedValue(null);
    messages.findRecentByThreadId.mockResolvedValue([]);
    messages.create.mockResolvedValue({ id: 'user-msg' });
    threads.create.mockResolvedValue({ id: 'new-thread', userId: 'u1' });
    threads.findById.mockResolvedValue({ id: 'old-thread', userId: 'u1' });
    threads.delete.mockResolvedValue(undefined);
    starts.start.mockImplementation(
      async (input: { storeUserMessage: (id: string) => Promise<unknown> }) =>
        input.storeUserMessage('user-msg'),
    );
    manager = new DeepResearchSurfaceStartManager(
      starts as never,
      messages as never,
      threads as never,
      preflight as never,
    );
  });

  it('passes the focus and the smaller-report choice of any surface to the job', async () => {
    await manager.start(send({}, { focus: 'Only EU rules', smallerReport: true }));

    expect(starts.start.mock.calls[0]?.[0]).toMatchObject({
      focus: 'Only EU rules',
      reportLength: 'SMALL',
    });
  });

  it('passes the language and date choice of any surface to the job', async () => {
    await manager.start(send({}, { languageScope: 'ALL', dateScope: 'WEEK' }));

    expect(starts.start.mock.calls[0]?.[0].scope).toEqual({
      languageScope: 'ALL',
      dateScope: 'WEEK',
    });
  });

  it('starts a full report with no focus when the surface sends neither', async () => {
    await manager.start(send());

    const input = starts.start.mock.calls[0]?.[0];
    expect(input.focus).toBeUndefined();
    expect(input.reportLength).not.toBe('SMALL');
  });

  it('admits ONE job through the normal-chat admission and stores the question once', async () => {
    const accepted = await manager.start(send());

    expect(accepted).toEqual({ messageId: 'user-msg', threadId: 'new-thread' });
    expect(starts.start).toHaveBeenCalledTimes(1);
    const input = starts.start.mock.calls[0]?.[0];
    expect(input).toMatchObject({
      userId: 'u1',
      provider: 'GEMINI',
      model: 'm1',
      confirmedPaid: true,
      confirmedPriceMicroUsd: 1_000_000,
      clientRequestId: REQUEST_ID,
    });
    expect(messages.create).toHaveBeenCalledTimes(1);
    expect(messages.create.mock.calls[0]?.[0]).toMatchObject({
      role: 'USER',
      content: 'What changed in the rules?',
      metadata: { deepResearchSurface: { kind: DeepResearchSurfaceKind.CONSENSUS } },
    });
  });

  it('checks EVERY model of the surface before anything is stored, and stores nothing when the check refuses', async () => {
    await manager.start(
      send(
        { kind: DeepResearchSurfaceKind.COMPARE },
        {
          models: [
            { provider: 'GEMINI', model: 'strong' },
            { provider: 'OPENAI', model: 'weak' },
          ],
        },
      ),
    );
    expect(preflight.assertCanRun).toHaveBeenCalledWith('u1', [
      { provider: 'GEMINI', model: 'strong' },
      { provider: 'OPENAI', model: 'weak' },
    ]);

    vi.clearAllMocks();
    preflight.assertCanRun.mockRejectedValue(new Error('allowance'));
    await expect(manager.start(send())).rejects.toThrow('allowance');
    expect(threads.create).not.toHaveBeenCalled();
    expect(starts.start).not.toHaveBeenCalled();
    expect(messages.create).not.toHaveBeenCalled();
  });

  it('keeps the validated request, without the text or the send-only fields, on the card', async () => {
    await manager.start(send());

    const plan = starts.start.mock.calls[0]?.[0].surface;
    expect(plan).toMatchObject({ kind: DeepResearchSurfaceKind.CONSENSUS, threadId: 'new-thread' });
    expect(plan.userMessageId).toBe(derivedId('u1', REQUEST_ID, DeepResearchIdPart.USER));
    expect(plan.request).toEqual({
      models: [{ provider: 'GEMINI', model: 'm1' }],
      threadId: 'new-thread',
    });
  });

  it('answers a network retry of the same send with what the first one stored', async () => {
    messages.findById.mockResolvedValue({ id: 'user-msg', threadId: 'old-thread' });

    expect(await manager.start(send())).toEqual({ messageId: 'user-msg', threadId: 'old-thread' });
    expect(starts.start).not.toHaveBeenCalled();
  });

  it("never replays into another user's chat", async () => {
    messages.findById.mockResolvedValue({ id: 'user-msg', threadId: 'old-thread' });
    threads.findById.mockResolvedValue({ id: 'old-thread', userId: 'someone-else' });

    await manager.start(send({}, { threadId: 'old-thread' })).catch(() => {});

    expect(starts.start).not.toHaveBeenCalledWith(
      expect.objectContaining({ threadId: 'old-thread' }),
    );
  });

  it.each([
    ['a local-only conversation', { localOnly: true }, {}],
    ['a message with no typed text', { topic: '.' }, { content: '.' }],
  ])('refuses %s by name and stores nothing', async (_name, over, request) => {
    await expect(manager.start(send(over, request))).rejects.toMatchObject({
      code: DEEP_RESEARCH_SURFACE_REFUSED_CODE,
    });
    expect(starts.start).not.toHaveBeenCalled();
    expect(messages.create).not.toHaveBeenCalled();
    expect(threads.create).not.toHaveBeenCalled();
  });

  it('leaves nothing behind when admission refuses (consent, credit, count): the new thread is removed', async () => {
    starts.start.mockRejectedValue(
      Object.assign(new Error('consent'), { code: 'DEEP_RESEARCH_CONSENT_REQUIRED' }),
    );

    await expect(manager.start(send())).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_CONSENT_REQUIRED',
    });

    expect(threads.delete).toHaveBeenCalledWith('new-thread');
    expect(messages.create).not.toHaveBeenCalled();
  });

  it('keeps an existing thread when admission refuses', async () => {
    starts.start.mockRejectedValue(new Error('no'));

    await expect(manager.start(send({}, { threadId: 'old-thread' }))).rejects.toThrow('no');

    expect(threads.delete).not.toHaveBeenCalled();
  });
});
