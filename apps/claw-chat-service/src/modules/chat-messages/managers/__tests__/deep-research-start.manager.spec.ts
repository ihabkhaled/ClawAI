import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';

import { BusinessException } from '../../../../common/errors';
import {
  DEEP_RESEARCH_CONSENT_REQUIRED_CODE,
  DEEP_RESEARCH_MODEL_REQUIRED_CODE,
  DEEP_RESEARCH_NO_CREDIT_OR_LIMIT_CODE,
  DEEP_RESEARCH_REFUSED_CODE,
  DEEP_RESEARCH_UNAVAILABLE_CODE,
} from '../../constants/deep-research.constants';
import { DeepResearchReportLength } from '../../enums/deep-research-report-length.enum';
import { DeepResearchStartKind } from '../../enums/deep-research-start-kind.enum';
import type { DeepResearchStartInput } from '../../types/deep-research.types';
import { DeepResearchStartManager } from '../deep-research-start.manager';

function build() {
  const client = {
    startJob: vi.fn().mockResolvedValue({ kind: DeepResearchStartKind.STARTED, jobId: 'job-9' }),
    cancelJob: vi.fn().mockResolvedValue(true),
  };
  const preflight = {
    assertCanWrite: vi.fn().mockResolvedValue({ reportLength: 'FULL', reportWords: 4000 }),
    check: vi.fn().mockResolvedValue({ fits: true }),
  };
  const messages = { create: vi.fn().mockResolvedValue({}) };
  const messagesFindById = vi.fn().mockResolvedValue(null);
  const streams = { emitCompletion: vi.fn() };
  const fallback = {
    resolve: vi.fn().mockResolvedValue(null),
    isUsable: vi.fn().mockResolvedValue(true),
  };
  const manager = new DeepResearchStartManager(
    client as never,
    preflight as never,
    { ...messages, findById: messagesFindById } as never,
    streams as never,
    fallback as never,
  );
  const storeUserMessage = vi
    .fn()
    .mockImplementation((id: string) => Promise.resolve({ id, role: 'USER' }));
  const input: DeepResearchStartInput = {
    userId: 'user-1',
    threadId: 'thread-1',
    topic: 'How do heat pumps age?',
    provider: 'GEMINI',
    model: 'big-model',
    confirmedPaid: false,
    recentTurns: [],
    storeUserMessage,
  };
  return {
    manager,
    client,
    preflight,
    messages,
    messagesFindById,
    fallback,
    streams,
    storeUserMessage,
    input,
  };
}

async function codeOf(promise: Promise<unknown>): Promise<{ code: string; status: number }> {
  try {
    await promise;
  } catch (error: unknown) {
    if (error instanceof BusinessException) {
      return { code: error.code, status: error.getStatus() };
    }
    throw error;
  }
  throw new Error('expected a refusal');
}

const startBody = (t: ReturnType<typeof build>) =>
  t.client.startJob.mock.calls[0]?.[0] as Record<string, unknown>;
const storedMeta = (t: ReturnType<typeof build>) =>
  (t.messages.create.mock.calls[0]?.[0] as { metadata: { deepResearch: Record<string, unknown> } })
    .metadata.deepResearch;

describe('the language of the report (plan A9)', () => {
  it.each([
    ['Arabic', 'ما هو تأثير الطاقة الشمسية على اقتصاد مصر؟', 'ar'],
    [
      'French',
      'Quel est l’impact de la recherche sur les pompes à chaleur dans les pays européens ?',
      'fr',
    ],
    ['English', 'What is the effect of heat pumps on the electricity grid in Europe?', 'en'],
    ['Arabic with English words asked for', 'اكتب التقرير بالإنجليزية عن الطاقة الشمسية', 'en'],
    ['English asking for French', 'Research solar subsidies and answer in French', 'fr'],
    ['French asking for English', 'Fais une recherche sur le solaire et réponds en anglais', 'en'],
  ])('sends %s as the report language and keeps it on the card', async (_name, topic, tag) => {
    const t = build();

    await t.manager.start({ ...t.input, topic });

    expect(startBody(t)['language']).toBe(tag);
    expect(storedMeta(t)['language']).toBe(tag);
  });

  it('sends no language when nothing is clear, so research-service keeps its own default', async () => {
    const t = build();

    await t.manager.start({ ...t.input, topic: '2024 2025 2026' });

    expect(startBody(t)).not.toHaveProperty('language');
  });

  it("reads a message that is only a link in the language of the user's earlier turn", async () => {
    const t = build();

    await t.manager.start({
      ...t.input,
      topic: 'https://example.test/article',
      recentTurns: [{ role: 'USER', content: 'ما هي أسباب ارتفاع الأسعار في الأسواق المحلية؟' }],
    });

    expect(startBody(t)['language']).toBe('ar');
  });
});

describe('the focus, the smaller report and the default model', () => {
  it('passes the focus text on to the job', async () => {
    const t = build();

    await t.manager.start({ ...t.input, focus: 'only European sources' });

    expect(startBody(t)['focus']).toBe('only European sources');
  });

  it('prices the smaller report the user chose and remembers its words for the writer', async () => {
    const t = build();
    t.preflight.assertCanWrite.mockResolvedValue({
      reportLength: DeepResearchReportLength.SMALL,
      reportWords: 1000,
    });

    await t.manager.start({ ...t.input, reportLength: DeepResearchReportLength.SMALL });

    expect(t.preflight.assertCanWrite).toHaveBeenCalledWith(
      'user-1',
      'GEMINI',
      'big-model',
      DeepResearchReportLength.SMALL,
    );
    expect(storedMeta(t)['reportWords']).toBe(1000);
  });

  it('does not remember words for a full report', async () => {
    const t = build();

    await t.manager.start(t.input);

    expect(storedMeta(t)).not.toHaveProperty('reportWords');
    expect(storedMeta(t)['narration']).toEqual({ key: 'deepResearch.stage.planning' });
  });

  it("writes with the chat's usual model when none was picked and the user may still use it", async () => {
    const t = build();

    await t.manager.start({
      ...t.input,
      provider: undefined,
      model: undefined,
      defaultModel: { provider: 'OPENAI', model: 'usual' },
    });

    expect(t.fallback.isUsable).toHaveBeenCalledWith('user-1', {
      provider: 'OPENAI',
      model: 'usual',
    });
    expect(startBody(t)['model']).toEqual({ provider: 'OPENAI', model: 'usual' });
    expect(t.fallback.resolve).not.toHaveBeenCalled();
  });

  it('falls back to the admin writer list when the usual model is no longer usable', async () => {
    const t = build();
    t.fallback.isUsable.mockResolvedValue(false);
    t.fallback.resolve.mockResolvedValue({ provider: 'GEMINI', model: 'listed' });

    await t.manager.start({
      ...t.input,
      provider: undefined,
      model: undefined,
      defaultModel: { provider: 'OPENAI', model: 'usual' },
    });

    expect(startBody(t)['model']).toEqual({ provider: 'GEMINI', model: 'listed' });
  });

  it('checks the AUTO suggestion with the model that would write, spending nothing', async () => {
    const t = build();

    const check = await t.manager.suggestionPreflight('user-1', {
      provider: 'OPENAI',
      model: 'usual',
    });

    expect(check).toEqual({ fits: true });
    expect(t.preflight.check).toHaveBeenCalledWith('user-1', 'OPENAI', 'usual');
    expect(t.client.startJob).not.toHaveBeenCalled();
  });

  it('gives the AUTO suggestion no check when no writer exists', async () => {
    const t = build();

    await expect(t.manager.suggestionPreflight('user-1', undefined)).resolves.toBeNull();
  });
});

describe('DeepResearchStartManager', () => {
  it('starts the job first, then stores the user message and a placeholder that carries the job id', async () => {
    const t = build();

    const stored = await t.manager.start(t.input);

    const body = t.client.startJob.mock.calls[0]?.[0] as Record<string, string>;
    expect(body['userId']).toBe('user-1');
    expect(body['userMessageId']).toBe((stored as unknown as { id: string }).id);
    expect(body['assistantMessageId']).toBeTruthy();
    expect(t.storeUserMessage).toHaveBeenCalledWith(body['userMessageId']);
    const placeholder = t.messages.create.mock.calls[0]?.[0] as {
      id: string;
      role: string;
      metadata: { deepResearch: { jobId: string; state: string } };
    };
    expect(placeholder.id).toBe(body['assistantMessageId']);
    expect(placeholder.role).toBe('ASSISTANT');
    expect(placeholder.metadata.deepResearch.jobId).toBe('job-9');
    expect(t.streams.emitCompletion).toHaveBeenCalledWith('thread-1', 'GEMINI', 'big-model');
    expect(t.client.startJob.mock.invocationCallOrder[0]).toBeLessThan(
      t.storeUserMessage.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('asks for the model to be picked when the thread has none and no writer is usable', async () => {
    const t = build();

    const refusal = await codeOf(
      t.manager.start({ ...t.input, provider: undefined, model: undefined }),
    );

    expect(refusal).toEqual({
      code: DEEP_RESEARCH_MODEL_REQUIRED_CODE,
      status: HttpStatus.BAD_REQUEST,
    });
    expect(t.client.startJob).not.toHaveBeenCalled();
  });

  it('refuses before the job when the allowance cannot cover a report: nothing started, stored or charged', async () => {
    const t = build();
    t.preflight.assertCanWrite.mockRejectedValue(
      new BusinessException(
        'small',
        'DEEP_RESEARCH_ALLOWANCE_TOO_SMALL',
        HttpStatus.TOO_MANY_REQUESTS,
      ),
    );

    const refusal = await codeOf(t.manager.start(t.input));

    expect(refusal.status).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(t.client.startJob).not.toHaveBeenCalled();
    expect(t.storeUserMessage).not.toHaveBeenCalled();
  });

  it('answers consent-required with 409 and the price, and stores nothing', async () => {
    const t = build();
    t.client.startJob.mockResolvedValue({
      kind: DeepResearchStartKind.CONSENT,
      priceMicroUsd: 250_000,
    });

    const refusal = await codeOf(t.manager.start(t.input));

    expect(refusal).toEqual({
      code: DEEP_RESEARCH_CONSENT_REQUIRED_CODE,
      status: HttpStatus.CONFLICT,
    });
    expect(t.storeUserMessage).not.toHaveBeenCalled();
    expect(t.messages.create).not.toHaveBeenCalled();
  });

  it('continues with confirmedPaid on the retry and sends the flag through', async () => {
    const t = build();

    await t.manager.start({ ...t.input, confirmedPaid: true });

    expect((t.client.startJob.mock.calls[0]?.[0] as Record<string, unknown>)['confirmedPaid']).toBe(
      true,
    );
  });

  it('answers no-credit with 402 and stores nothing', async () => {
    const t = build();
    t.client.startJob.mockResolvedValue({
      kind: DeepResearchStartKind.REFUSED,
      code: DEEP_RESEARCH_NO_CREDIT_OR_LIMIT_CODE,
      status: 402,
    });

    const refusal = await codeOf(t.manager.start(t.input));

    expect(refusal).toEqual({
      code: DEEP_RESEARCH_NO_CREDIT_OR_LIMIT_CODE,
      status: HttpStatus.PAYMENT_REQUIRED,
    });
    expect(t.messages.create).not.toHaveBeenCalled();
  });

  it.each([
    [403, HttpStatus.FORBIDDEN],
    [400, HttpStatus.BAD_REQUEST],
    [422, HttpStatus.BAD_REQUEST],
  ])(
    'maps any other refusal (%i) to a typed refusal and stores nothing',
    async (status, expected) => {
      const t = build();
      t.client.startJob.mockResolvedValue({
        kind: DeepResearchStartKind.REFUSED,
        code: 'SWITCH_OFF',
        status,
      });

      const refusal = await codeOf(t.manager.start(t.input));

      expect(refusal).toEqual({ code: DEEP_RESEARCH_REFUSED_CODE, status: expected });
      expect(t.storeUserMessage).not.toHaveBeenCalled();
    },
  );

  it('answers 503 and stores nothing when research-service does not answer', async () => {
    const t = build();
    t.client.startJob.mockRejectedValue(new Error('timeout'));

    const refusal = await codeOf(t.manager.start(t.input));

    expect(refusal).toEqual({
      code: DEEP_RESEARCH_UNAVAILABLE_CODE,
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
    expect(t.messages.create).not.toHaveBeenCalled();
    // Not 'nothing was charged': a timeout does not prove that.
    await expect(t.manager.start(t.input)).rejects.toThrow(/could not confirm/u);
    expect(t.messages.create).not.toHaveBeenCalled();
  });

  it('sends a short context summary of the earlier turns, never the whole thread', async () => {
    const t = build();

    await t.manager.start({
      ...t.input,
      recentTurns: [{ role: 'USER', content: 'We were talking about heat pumps.' }],
    });

    const body = t.client.startJob.mock.calls[0]?.[0] as { contextSummary?: string };
    expect(body.contextSummary).toContain('heat pumps');
  });

  it('uses the first writer the admin listed that the plan may use when the chat is on Auto', async () => {
    const t = build();
    t.fallback.resolve.mockResolvedValue({ provider: 'OLLAMA', model: 'writer-1' });

    await t.manager.start({ ...t.input, provider: undefined, model: undefined });

    expect(t.fallback.resolve).toHaveBeenCalledWith('user-1', null);
    expect(t.preflight.assertCanWrite).toHaveBeenCalledWith('user-1', 'OLLAMA', 'writer-1', 'FULL');
    expect((t.client.startJob.mock.calls[0]?.[0] as { model: unknown }).model).toEqual({
      provider: 'OLLAMA',
      model: 'writer-1',
    });
  });

  it('keys the job by the page request id and derives the same message ids for the same send', async () => {
    const first = build();
    const second = build();
    const clientRequestId = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';

    await first.manager.start({ ...first.input, clientRequestId });
    await second.manager.start({ ...second.input, clientRequestId });

    const a = first.client.startJob.mock.calls[0]?.[0] as Record<string, string>;
    const b = second.client.startJob.mock.calls[0]?.[0] as Record<string, string>;
    expect(a['userMessageId']).toBe(b['userMessageId']);
    expect(a['assistantMessageId']).toBe(b['assistantMessageId']);
    expect(a['userMessageId']).not.toBe(a['assistantMessageId']);
    expect(a['userMessageId']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/u,
    );
  });

  it('returns the stored message of a retried send and starts nothing, charges nothing', async () => {
    const t = build();
    t.messagesFindById.mockResolvedValue({ id: 'stored', threadId: 'thread-1' });

    const result = await t.manager.start({
      ...t.input,
      clientRequestId: '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b',
    });

    expect(result).toEqual({ id: 'stored', threadId: 'thread-1' });
    expect(t.client.startJob).not.toHaveBeenCalled();
    expect(t.preflight.assertCanWrite).not.toHaveBeenCalled();
  });

  it('does not return a message of another thread as a replay', async () => {
    const t = build();
    t.messagesFindById.mockResolvedValue({ id: 'stored', threadId: 'other-thread' });

    await t.manager.start({ ...t.input, clientRequestId: '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b' });

    expect(t.client.startJob).toHaveBeenCalledOnce();
  });

  it('sends the agreed price only together with the confirmation', async () => {
    const withBoth = build();
    await withBoth.manager.start({
      ...withBoth.input,
      confirmedPaid: true,
      confirmedPriceMicroUsd: 1_000_000,
    });
    expect(
      (withBoth.client.startJob.mock.calls[0]?.[0] as Record<string, unknown>)[
        'confirmedPriceMicroUsd'
      ],
    ).toBe(1_000_000);

    const priceOnly = build();
    await priceOnly.manager.start({
      ...priceOnly.input,
      confirmedPaid: false,
      confirmedPriceMicroUsd: 1_000_000,
    });
    expect(
      (priceOnly.client.startJob.mock.calls[0]?.[0] as Record<string, unknown>)[
        'confirmedPriceMicroUsd'
      ],
    ).toBeUndefined();
  });

  it('cancels the started job when its messages cannot be stored, and the error still reaches the user', async () => {
    const t = build();
    t.storeUserMessage.mockRejectedValue(new Error('database down'));

    await expect(t.manager.start(t.input)).rejects.toThrow('database down');

    expect(t.client.cancelJob).toHaveBeenCalledWith('job-9', 'user-1', expect.any(Number));
  });

  it('cancels the job when only the placeholder cannot be stored', async () => {
    const t = build();
    t.messages.create.mockRejectedValue(new Error('constraint'));

    await expect(t.manager.start(t.input)).rejects.toThrow('constraint');

    expect(t.client.cancelJob).toHaveBeenCalledOnce();
  });

  it('gives an edit and resend a fresh job key, never the first job of the same message', async () => {
    const t = build();

    await t.manager.start({ ...t.input, clientRequestId: '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b' });
    const body = t.client.startJob.mock.calls[0]?.[0] as Record<string, string>;

    expect(body['userMessageId']).not.toBe('existing-1');
    expect(t.storeUserMessage).toHaveBeenCalledWith(body['userMessageId']);
  });
});
