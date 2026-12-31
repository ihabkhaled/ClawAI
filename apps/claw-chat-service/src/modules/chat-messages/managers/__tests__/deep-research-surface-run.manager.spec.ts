import { DeepResearchReportOutcome } from '@claw/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { reportTextFor } from '../../constants/deep-research-sources-only-text.constants';
import { DeepResearchMessageState } from '../../enums/deep-research-state.enum';
import {
  DeepResearchSurfaceKind,
  DeepResearchSurfaceOutcome,
  DeepResearchSurfaceRerunResult,
} from '../../enums/deep-research-surface-kind.enum';
import { currentDeepResearchScope } from '../../utilities/deep-research-surface-scope.utility';
import { DeepResearchSurfaceRunManager } from '../deep-research-surface-run.manager';

const KIND = DeepResearchSurfaceKind.COMPARE;
const payload = { jobId: 'job-1', ownerId: 'u1', threadId: 't1', assistantMessageId: 'card-1' };
const plan = {
  kind: KIND,
  threadId: 't1',
  userMessageId: 'user-1',
  request: {
    models: [
      { provider: 'GEMINI', model: 'm1' },
      { provider: 'OPENAI', model: 'm2' },
    ],
  },
};
const cardWith = (state: string, surface: unknown = plan) => ({
  id: 'card-1',
  threadId: 't1',
  content: '',
  provider: 'GEMINI',
  model: 'm1',
  metadata: { type: 'deep_research', deepResearch: { jobId: 'job-1', state, surface } },
});
const evidence = (count: number) => ({
  sources: Array.from({ length: count }, (_, position) => ({
    index: position + 1,
    url: `https://example.org/${String(position + 1)}`,
    host: 'example.org',
    title: `Page ${String(position + 1)}`,
    readRoute: 'DIRECT',
    note: null,
    excerpt: 'A fact.',
  })),
  coverage: { searches: 4, linksSeen: 9, pagesRead: 2, pagesNotOpened: 1, languages: [] },
});

describe('DeepResearchSurfaceRunManager', () => {
  const client = { readEvidence: vi.fn(), writeBack: vi.fn() };
  const messages = { findById: vi.fn(), updateAssistantContent: vi.fn() };
  const threads = { findById: vi.fn() };
  const redisClient = { get: vi.fn(), set: vi.fn(), eval: vi.fn() };
  const streams = { emitCompletion: vi.fn() };
  const contextWindow = { findContextWindowTokens: vi.fn() };
  const runner = vi.fn();
  let manager: DeepResearchSurfaceRunManager;
  let seenScope: ReturnType<typeof currentDeepResearchScope>;

  beforeEach(() => {
    vi.clearAllMocks();
    messages.findById.mockImplementation(async (id: string) =>
      id === 'card-1'
        ? cardWith('PENDING')
        : { id: 'user-1', threadId: 't1', content: 'The question', metadata: null },
    );
    messages.updateAssistantContent.mockResolvedValue(true);
    threads.findById.mockResolvedValue({ id: 't1', userId: 'u1' });
    redisClient.get.mockResolvedValue(null);
    redisClient.eval.mockResolvedValue(1);
    client.readEvidence.mockResolvedValue(evidence(3));
    client.writeBack.mockResolvedValue(undefined);
    contextWindow.findContextWindowTokens.mockResolvedValue(128_000);
    runner.mockImplementation(async () => {
      seenScope = currentDeepResearchScope();
    });
    seenScope = undefined;
    manager = new DeepResearchSurfaceRunManager(
      client as never,
      messages as never,
      threads as never,
      { getClient: () => redisClient } as never,
      streams as never,
      contextWindow as never,
      { start: vi.fn() } as never,
    );
    manager.registerRunner(runner);
  });

  it('leaves a card of normal chat to the report writer', async () => {
    messages.findById.mockResolvedValue({ ...cardWith('PENDING', null) });

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.NOT_A_SURFACE);
    expect(runner).not.toHaveBeenCalled();
  });

  it('leaves a deleted thread to the report writer, which handles it as normal chat does', async () => {
    threads.findById.mockResolvedValue(null);

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.NOT_A_SURFACE);
    expect(runner).not.toHaveBeenCalled();
  });

  it("never runs for another owner's card", async () => {
    threads.findById.mockResolvedValue({ id: 't1', userId: 'someone-else' });

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.NOT_A_SURFACE);
  });

  it('runs the surface ONCE from the job sources and writes the card back', async () => {
    const outcome = await manager.handle(payload);

    expect(outcome).toBe(DeepResearchSurfaceOutcome.STARTED);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner.mock.calls[0]?.[0]).toBe(KIND);
    expect(seenScope?.adoptUserMessageId).toBe('user-1');
    expect(seenScope?.rerun).toBe(false);
    expect(seenScope?.sources.result.evidence).toContain('A fact.');
    expect(client.writeBack).toHaveBeenCalledWith(
      'job-1',
      'u1',
      expect.objectContaining({ outcome: DeepResearchReportOutcome.WRITTEN, partial: false }),
      expect.anything(),
    );
    expect(redisClient.set).toHaveBeenCalledWith(
      expect.stringContaining('job-1'),
      '1',
      'EX',
      expect.any(Number),
    );
  });

  it('reads the question from the stored user message, not from the plan', async () => {
    await manager.handle(payload);

    expect(runner.mock.calls[0]?.[2]).toMatchObject({ content: 'The question' });
  });

  it('is a no-op on a redelivered event after the run', async () => {
    redisClient.get.mockResolvedValue('1');

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.ALREADY_DONE);
    expect(runner).not.toHaveBeenCalled();
    expect(client.writeBack).not.toHaveBeenCalled();
  });

  it('does not run while another replica holds the lock', async () => {
    redisClient.eval.mockResolvedValue(0);

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.BUSY);
    expect(runner).not.toHaveBeenCalled();
  });

  it('runs no model when the job found no sources, and fails the job', async () => {
    client.readEvidence.mockResolvedValue(evidence(0));

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.NO_SOURCES);
    expect(runner).not.toHaveBeenCalled();
    expect(client.writeBack).toHaveBeenCalledWith(
      'job-1',
      'u1',
      { outcome: DeepResearchReportOutcome.FAILED },
      expect.anything(),
    );
  });

  it('keeps the sources and tells the job it FAILED when a gate refuses the run: the count and the price go back', async () => {
    runner.mockRejectedValue(new Error('plan limit'));

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.RUN_REFUSED);
    expect(client.writeBack).toHaveBeenCalledTimes(1);
    expect(client.writeBack).toHaveBeenCalledWith(
      'job-1',
      'u1',
      { outcome: DeepResearchReportOutcome.FAILED },
      expect.anything(),
    );
    const last = messages.updateAssistantContent.mock.calls.at(-1)?.[1] as {
      content: string;
      metadata: { deepResearch: { state: string; partialReason?: string } };
    };
    expect(last.metadata.deepResearch).toMatchObject({
      state: 'PARTIAL',
      partialReason: 'sources-only',
    });
    expect(last.content).toContain(reportTextFor('en').notCounted);
  });

  it('sends a redelivered refused card as FAILED again, once per delivery, never as a written report', async () => {
    messages.findById.mockImplementation(async (id: string) =>
      id === 'card-1'
        ? {
            ...cardWith('PARTIAL'),
            metadata: {
              type: 'deep_research',
              deepResearch: {
                jobId: 'job-1',
                state: 'PARTIAL',
                partialReason: 'sources-only',
                surface: plan,
              },
            },
          }
        : { id: 'user-1', threadId: 't1', content: 'Q', metadata: null },
    );

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.ALREADY_DONE);
    expect(runner).not.toHaveBeenCalled();
    expect(client.writeBack).toHaveBeenCalledTimes(1);
    expect(client.writeBack).toHaveBeenCalledWith(
      'job-1',
      'u1',
      { outcome: DeepResearchReportOutcome.FAILED },
      expect.anything(),
    );
  });

  it('does not ask the models again for a card an earlier attempt left WRITING', async () => {
    messages.findById.mockImplementation(async (id: string) =>
      id === 'card-1'
        ? cardWith('WRITING')
        : { id: 'user-1', threadId: 't1', content: 'Q', metadata: null },
    );

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.STARTED);
    expect(runner).not.toHaveBeenCalled();
    expect(client.writeBack).toHaveBeenCalledTimes(1);
  });

  it('only re-sends the write-back for a card already in a final state', async () => {
    messages.findById.mockImplementation(async (id: string) =>
      id === 'card-1'
        ? cardWith('WRITTEN')
        : { id: 'user-1', threadId: 't1', content: 'Q', metadata: null },
    );

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.ALREADY_DONE);
    expect(runner).not.toHaveBeenCalled();
    expect(client.writeBack).toHaveBeenCalledTimes(1);
  });

  it('answers JOB_GONE when the job evidence cannot be read any more', async () => {
    client.readEvidence.mockResolvedValue(null);

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.JOB_GONE);
    expect(runner).not.toHaveBeenCalled();
  });

  it('runs no model for a job of a newer price rule, which has no funding grant', async () => {
    client.readEvidence.mockResolvedValue({ ...evidence(3), pricePolicyVersion: 2 });

    expect(await manager.handle(payload)).toBe(DeepResearchSurfaceOutcome.JOB_GONE);
    expect(runner).not.toHaveBeenCalled();
    expect(client.writeBack).not.toHaveBeenCalled();
  });

  describe('rerun (regenerate on an answer)', () => {
    const userMessage = {
      threadId: 't1',
      metadata: { deepResearchSurface: { kind: KIND, cardId: 'card-1' } },
    };

    beforeEach(() => {
      messages.findById.mockImplementation(async (id: string) =>
        id === 'card-1'
          ? cardWith('WRITTEN')
          : { id: 'user-1', threadId: 't1', content: 'The question', metadata: null },
      );
    });

    it('is not for a message that is not a surface run', async () => {
      expect(
        await manager.rerun({ userId: 'u1', userMessage: { threadId: 't1', metadata: null } }),
      ).toBe(DeepResearchSurfaceRerunResult.NOT_A_SURFACE);
    });

    it('runs the same surface again from the same sources, with no new job and no write-back', async () => {
      const result = await manager.rerun({ userId: 'u1', userMessage });

      expect(result).toBe(DeepResearchSurfaceRerunResult.STARTED);
      expect(runner).toHaveBeenCalledTimes(1);
      expect(seenScope?.rerun).toBe(true);
      expect(seenScope?.adoptUserMessageId).toBeUndefined();
      expect(client.writeBack).not.toHaveBeenCalled();
    });

    it('waits while the job is still running', async () => {
      messages.findById.mockImplementation(async (id: string) =>
        id === 'card-1' ? cardWith(DeepResearchMessageState.WRITING) : null,
      );

      expect(await manager.rerun({ userId: 'u1', userMessage })).toBe(
        DeepResearchSurfaceRerunResult.BUSY,
      );
      expect(runner).not.toHaveBeenCalled();
    });

    it('says the sources are gone when the card or the evidence is', async () => {
      client.readEvidence.mockResolvedValue(null);
      expect(await manager.rerun({ userId: 'u1', userMessage })).toBe(
        DeepResearchSurfaceRerunResult.SOURCES_GONE,
      );

      messages.findById.mockResolvedValue(null);
      expect(await manager.rerun({ userId: 'u1', userMessage })).toBe(
        DeepResearchSurfaceRerunResult.SOURCES_GONE,
      );
    });

    it("never runs another user's sources", async () => {
      expect(await manager.rerun({ userId: 'intruder', userMessage })).toBe(
        DeepResearchSurfaceRerunResult.SOURCES_GONE,
      );
      expect(runner).not.toHaveBeenCalled();
    });
  });

  describe('the card text in the report language', () => {
    const written = () =>
      messages.updateAssistantContent.mock.calls.map(
        (call) => (call[1] as { content?: string }).content ?? '',
      );

    it.each([
      ['ar', 3, 'cardIntro'],
      ['fr', 3, 'cardIntro'],
      ['zh', 0, 'cardNoSources'],
      ['fr', 0, 'cardNoSources'],
      ['xx', 0, 'cardNoSources'],
    ] as const)(
      'says the %s card with %s sources in its own words (%s)',
      async (language, count, key) => {
        client.readEvidence.mockResolvedValue({ ...evidence(count), language });

        await manager.handle(payload);

        expect(written().some((text) => text.includes(reportTextFor(language)[key]))).toBe(true);
      },
    );

    it('says the refused card in Arabic and in English', async () => {
      runner.mockRejectedValue(new Error('plan limit'));
      client.readEvidence.mockResolvedValue({ ...evidence(2), language: 'ar' });

      await manager.handle(payload);

      expect(written().some((text) => text.includes(reportTextFor('ar').cardRunRefused))).toBe(
        true,
      );
      expect(reportTextFor('xx').cardRunRefused).toContain('could not be asked');
    });
  });
});
