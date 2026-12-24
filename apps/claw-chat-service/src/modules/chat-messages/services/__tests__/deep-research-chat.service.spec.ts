import { vi } from 'vitest';

import { DeepResearchMessageState } from '../../enums/deep-research-state.enum';
import { DeepResearchRewriteResult } from '../../enums/deep-research-writer-outcome.enum';
import { deepResearchMetadata } from '../../utilities/deep-research-metadata.utility';
import { DeepResearchChatService } from '../deep-research-chat.service';

const finished = (state = DeepResearchMessageState.WRITTEN) => ({
  id: 'msg-1',
  threadId: 'thread-1',
  content: 'The report.',
  provider: 'GEMINI',
  model: 'big',
  metadata: deepResearchMetadata({ jobId: 'job-1', state, provider: 'GEMINI', model: 'big' }),
});

function build(message: unknown = finished(), owner = 'user-1') {
  const preflight = {
    check: vi.fn().mockResolvedValue({ fits: true }),
    assertCanWrite: vi.fn().mockResolvedValue(undefined),
  };
  const messages = {
    findById: vi.fn().mockResolvedValue(message),
    create: vi
      .fn()
      .mockImplementation((data: Record<string, unknown>) =>
        Promise.resolve({ id: 'summary-1', ...data }),
      ),
  };
  const threads = { findById: vi.fn().mockResolvedValue({ id: 'thread-1', userId: owner }) };
  const call = vi
    .fn()
    .mockResolvedValue({ content: 'Short version.', provider: 'GEMINI', model: 'big' });
  const runner = { forRun: vi.fn(() => call) };
  const contextWindow = { findContextWindowTokens: vi.fn().mockResolvedValue(100_000) };
  const cancellation = { cancel: vi.fn().mockResolvedValue(true) };
  const streams = { emitCompletion: vi.fn() };
  const writer = { rewrite: vi.fn().mockResolvedValue(DeepResearchRewriteResult.STARTED) };
  const service = new DeepResearchChatService(
    preflight as never,
    messages as never,
    threads as never,
    runner as never,
    contextWindow as never,
    cancellation as never,
    streams as never,
    writer as never,
  );
  return { service, preflight, messages, call, cancellation, streams, writer };
}

describe('DeepResearchChatService', () => {
  it('shows the model check without spending anything', async () => {
    const t = build();
    await t.service.preflightFor('user-1', 'GEMINI', 'big');
    expect(t.preflight.check).toHaveBeenCalledWith('user-1', 'GEMINI', 'big', 'FULL');
    expect(t.call).not.toHaveBeenCalled();
  });

  it('stops the writer of the owner by its own key, never the thread key', async () => {
    const t = build(finished(DeepResearchMessageState.WRITING));
    await expect(t.service.stop('user-1', 'msg-1')).resolves.toEqual({ stopped: true });
    expect(t.cancellation.cancel).toHaveBeenCalledWith('deep-research:job-1');
  });

  it('answers not-found, not forbidden, for another user message (no leak of whose it is)', async () => {
    const t = build(finished(), 'someone-else');
    await expect(t.service.stop('user-1', 'msg-1')).rejects.toMatchObject({ status: 404 });
    await expect(t.service.summarize('user-1', 'msg-1')).rejects.toMatchObject({ status: 404 });
    await expect(t.service.rewrite('user-1', 'msg-1')).rejects.toMatchObject({ status: 404 });
    expect(t.call).not.toHaveBeenCalled();
    expect(t.writer.rewrite).not.toHaveBeenCalled();
  });

  it('answers not-found for a message that is not a report', async () => {
    const t = build({ ...finished(), metadata: null });
    await expect(t.service.summarize('user-1', 'msg-1')).rejects.toMatchObject({ status: 404 });
  });

  it('writes a short version as its own answer, after the allowance check, through the chokepoint runner', async () => {
    const t = build();

    const stored = await t.service.summarize('user-1', 'msg-1');

    expect(t.preflight.assertCanWrite).toHaveBeenCalledWith('user-1', 'GEMINI', 'big');
    expect(t.call).toHaveBeenCalledOnce();
    expect(stored).toMatchObject({
      content: 'Short version.',
      metadata: { type: 'deep_research_summary', summaryOf: 'msg-1', outsideTextUsed: true },
    });
    expect(t.streams.emitCompletion).toHaveBeenCalledWith('thread-1', 'GEMINI', 'big');
  });

  it('refuses a short version while the report is still being written', async () => {
    const t = build(finished(DeepResearchMessageState.WRITING));
    await expect(t.service.summarize('user-1', 'msg-1')).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_REPORT_NOT_FINISHED',
    });
    expect(t.call).not.toHaveBeenCalled();
  });

  it('refuses a short version when the user limit cannot cover it, before any model call', async () => {
    const t = build();
    t.preflight.assertCanWrite.mockRejectedValue(
      Object.assign(new Error('limit'), { status: 429 }),
    );
    await expect(t.service.summarize('user-1', 'msg-1')).rejects.toThrow('limit');
    expect(t.call).not.toHaveBeenCalled();
  });

  it('cuts a report longer than the window at a paragraph and says so', async () => {
    const t = build({
      ...finished(),
      content: `${'word '.repeat(100)}\n\n${'x'.repeat(2_000_000)}`,
    });
    await t.service.summarize('user-1', 'msg-1');
    const prompt = (t.call.mock.calls[0]?.[0] as { prompt: string }).prompt;
    expect(prompt).toContain('did not fit this model');
    expect(prompt.length).toBeLessThan(2_000_000);
  });

  it('rewrites a finished report through the writer after the allowance check', async () => {
    const t = build();
    await t.service.rewrite('user-1', 'msg-1');
    expect(t.preflight.assertCanWrite).toHaveBeenCalled();
    expect(t.writer.rewrite).toHaveBeenCalledWith({
      userId: 'user-1',
      message: expect.objectContaining({ id: 'msg-1' }),
    });
  });

  it.each([
    DeepResearchMessageState.WRITING,
    DeepResearchMessageState.RESEARCHING,
    DeepResearchMessageState.FAILED,
  ])('refuses a rewrite of a report in state %s', async (state) => {
    const t = build(finished(state));
    await expect(t.service.rewrite('user-1', 'msg-1')).rejects.toMatchObject({
      code: 'DEEP_RESEARCH_REPORT_NOT_FINISHED',
    });
    expect(t.writer.rewrite).not.toHaveBeenCalled();
  });

  it('refuses a rewrite whose sources are gone or whose job is busy', async () => {
    const t = build();
    t.writer.rewrite.mockResolvedValue(DeepResearchRewriteResult.SOURCES_GONE);
    await expect(t.service.rewrite('user-1', 'msg-1')).rejects.toMatchObject({ status: 409 });
    t.writer.rewrite.mockResolvedValue(DeepResearchRewriteResult.BUSY);
    await expect(t.service.rewrite('user-1', 'msg-1')).rejects.toMatchObject({ status: 409 });
  });
});
