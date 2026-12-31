import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchSuggestionCard } from '@/components/research/deep/chat/deep-research-suggestion-card';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { ChatMessage } from '@/types';
import type { DeepResearchSuggestion } from '@/types/deep-research-chat.types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';

const chat = vi.hoisted(() => ({ createMessage: vi.fn(), getMessagesPaginated: vi.fn() }));
const research = vi.hoisted(() => ({
  eligibility: vi.fn(),
  preflight: vi.fn(),
  checkDisclosure: vi.fn(),
}));
vi.mock('@/repositories/chat/chat.repository', () => ({ chatRepository: chat }));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: research,
}));
vi.mock('@/lib/i18n', async () => (await import('./deep-chat-i18n.mock')).deepChatI18nModule());
vi.mock('@/components/chat/chat-limit-notice-card', () => ({
  ChatLimitNoticeCard: () => <p data-testid="limit-notice" />,
}));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('@/components/research/deep/chat/deep-research-gate-dialog.lazy', async () => ({
  DeepResearchGateDialogLazy: (
    await import('@/components/research/deep/chat/deep-research-gate-dialog')
  ).DeepResearchGateDialog,
}));

const eligibility = (over: Partial<NonNullable<DeepResearchEligibility['allowance']>>) =>
  ({
    available: true,
    reason: null,
    caps: null,
    monthlyJobs: 5,
    jobsUsedThisMonth: 0,
    pricesSet: true,
    allowance: {
      size: 'STANDARD',
      limit: 5,
      used: 2,
      remaining: 3,
      priceMicroUsd: 1_000_000,
      creditAvailableMicroUsd: 3_000_000,
      exempt: false,
      blockedBy: null,
      ...over,
    },
  }) satisfies DeepResearchEligibility;

const message = { id: 'answer-1', threadId: 'thread-1' } as ChatMessage;
const question = {
  id: 'q-1',
  role: 'USER',
  content: 'How is lithium recovered?',
  createdAt: '2026-12-17T10:00:00.000Z',
};

function show(
  data: DeepResearchEligibility,
  answer: Partial<ChatMessage> = message,
  suggestion: DeepResearchSuggestion = { suggested: true },
) {
  const client = new QueryClient();
  client.setQueryData(queryKeys.deepResearch.eligibility(), data);
  research.eligibility.mockResolvedValue(data);
  return render(
    <QueryClientProvider client={client}>
      <DeepResearchSuggestionCard message={answer as ChatMessage} suggestion={suggestion} />
    </QueryClientProvider>,
  );
}

describe('the AUTO suggestion card', () => {
  beforeEach(() => {
    chat.createMessage.mockReset().mockResolvedValue({ id: 'new', threadId: 'thread-1' });
    chat.getMessagesPaginated.mockReset().mockResolvedValue({ data: [question], meta: {} });
    research.eligibility.mockReset();
    research.preflight.mockReset();
  });

  it('shows the privacy warning for a flagged question, and closing it frees the button', async () => {
    research.checkDisclosure.mockResolvedValue({
      findings: [{ category: 'PERSONAL', excerpt: 'ja…' }],
      revision: 'r1',
      recipients: ['SEARCH_ENGINES'],
      sendAsWrittenAllowed: true,
      redacted: { topic: '[removed]', questions: [], focus: null },
    });
    show({ ...eligibility({}), disclosureCheck: true });
    await screen.findByText(/3 of 5 included jobs left/);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Run Deep research' });
    fireEvent.click(button);
    expect(await screen.findByTestId('deep-disclosure')).toBeTruthy();
    fireEvent.keyDown(screen.getByTestId('deep-disclosure'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('deep-disclosure')).toBeNull());
    expect(button.disabled).toBe(false);
    expect(chat.createMessage).not.toHaveBeenCalled();
  });

  it('shows the plan limit on the card when the server refuses the send', async () => {
    chat.createMessage.mockRejectedValue(
      Object.assign(new Error('Feature not available on your plan'), {
        code: 'PLAN_FEATURE_DISABLED',
        status: 403,
      }),
    );
    show(eligibility({}));
    await screen.findByText(/3 of 5 included jobs left/);
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    expect(await screen.findByTestId('limit-notice')).toBeTruthy();
  });

  it('offers nothing while Deep research is switched off', () => {
    show({ ...eligibility({}), available: false, allowance: null });
    expect(screen.queryByTestId('deep-research-suggestion')).toBeNull();
  });

  it('says how many jobs are left and that it uses one, and starts nothing by itself', async () => {
    show(eligibility({}));
    expect(screen.getByText(/uses one of your monthly Deep research jobs/)).toBeTruthy();
    await screen.findByText(/3 of 5 included jobs left this month/);
    expect(chat.createMessage).not.toHaveBeenCalled();
    expect(chat.getMessagesPaginated).not.toHaveBeenCalled();
  });

  it('sends the question as a Deep research message on the click when the job is included', async () => {
    show(eligibility({}));
    await screen.findByText(/3 of 5 included jobs left/);
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    await waitFor(() => expect(chat.createMessage).toHaveBeenCalledTimes(1));
    expect(chat.getMessagesPaginated).toHaveBeenCalledWith('thread-1', 'answer-1', 6);
    const body = chat.createMessage.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(body).toMatchObject({
      content: 'How is lithium recovered?',
      researchMode: 'DEEP_RESEARCH',
    });
    expect(body['confirmedPaid']).toBeUndefined();
    expect(typeof body['clientRequestId']).toBe('string');
  });

  it('checks the model that wrote the answer and sends it, so the warning and the writer match', async () => {
    research.preflight.mockResolvedValue({
      provider: 'p',
      model: 'tiny',
      contextWindowTokens: 4_000,
      maxOutputTokens: 500,
      warnings: ['SMALL_CONTEXT'],
      estimatedTokens: 30_000,
      remainingTokens: null,
      fits: true,
    });
    show(eligibility({}), { id: 'answer-1', threadId: 'thread-1', provider: 'p', model: 'tiny' });
    await screen.findByText(/3 of 5 included jobs left/);
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    expect(await screen.findByText(/may be too small for a long report/)).toBeTruthy();
    expect(research.preflight).toHaveBeenCalledWith('p', 'tiny');
    expect(chat.createMessage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Start anyway' }));
    await waitFor(() => expect(chat.createMessage).toHaveBeenCalledTimes(1));
    expect(chat.createMessage.mock.calls[0]?.[0]).toMatchObject({
      provider: 'p',
      model: 'tiny',
      researchMode: 'DEEP_RESEARCH',
    });
  });

  it('uses the check the server attached, asks nothing, and sends the chosen other model', async () => {
    show(eligibility({}), message, {
      suggested: true,
      preflight: {
        provider: 'p',
        model: 'tiny',
        contextWindowTokens: 4_000,
        maxOutputTokens: 500,
        warnings: ['SLOW_STREAMING' as never],
        estimatedTokens: 90_000,
        remainingTokens: 10_000,
        fits: false,
        reportWords: 12_000,
        options: { otherModels: [{ provider: 'p', model: 'big', estimatedTokens: 8_000 }] },
      },
    });
    await screen.findByText(/3 of 5 included jobs left/);
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    expect(await screen.findByText(/streams slowly/)).toBeTruthy();
    expect(research.preflight).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('deep-research-gate-other-model'));
    await waitFor(() => expect(chat.createMessage).toHaveBeenCalledTimes(1));
    expect(chat.createMessage.mock.calls[0]?.[0]).toMatchObject({ provider: 'p', model: 'big' });
  });

  it('offers the smaller report when the server says the full one does not fit', async () => {
    research.preflight.mockResolvedValue({
      provider: 'p',
      model: 'm',
      contextWindowTokens: 128_000,
      maxOutputTokens: 16_000,
      warnings: [],
      estimatedTokens: 90_000,
      remainingTokens: 10_000,
      fits: false,
      smallerReport: { fits: true, estimatedTokens: 8_000 },
    });
    show(eligibility({}), { id: 'answer-1', threadId: 'thread-1', provider: 'p', model: 'm' });
    await screen.findByText(/3 of 5 included jobs left/);
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    fireEvent.click(await screen.findByTestId('deep-research-gate-smaller'));
    await waitFor(() => expect(chat.createMessage).toHaveBeenCalledTimes(1));
    expect(chat.createMessage.mock.calls[0]?.[0]).toMatchObject({ smallerReport: true });
  });

  it('asks for the $1.00 consent first and sends nothing until the user agrees', async () => {
    show(eligibility({ remaining: 0, used: 5 }));
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    expect(await screen.findByText('This one costs $1.00 from your credit')).toBeTruthy();
    expect(chat.createMessage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Pay $1.00 and start' }));
    await waitFor(() => expect(chat.createMessage).toHaveBeenCalledTimes(1));
    expect(chat.createMessage.mock.calls[0]?.[0]).toMatchObject({
      confirmedPaid: true,
      confirmedPriceMicroUsd: 1_000_000,
    });
  });

  it('shows the top-up link and starts nothing when there is no credit and no count', async () => {
    show(eligibility({ remaining: 0, used: 5, creditAvailableMicroUsd: 0 }));
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    expect(await screen.findByRole('link', { name: 'Add credit' })).toBeTruthy();
    expect(chat.createMessage).not.toHaveBeenCalled();
  });

  it('does not start when the user closes the box', async () => {
    show(eligibility({ remaining: 0, used: 5 }));
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    fireEvent.click(await screen.findByRole('button', { name: 'common.cancel' }));
    expect(chat.createMessage).not.toHaveBeenCalled();
  });

  it('starts nothing when the question before the suggestion cannot be found', async () => {
    chat.getMessagesPaginated.mockResolvedValue({ data: [], meta: {} });
    show(eligibility({}));
    await screen.findByText(/3 of 5 included jobs left/);
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    await waitFor(() => expect(chat.getMessagesPaginated).toHaveBeenCalled());
    expect(chat.createMessage).not.toHaveBeenCalled();
  });

  it('disables the button when the plan blocks the feature', async () => {
    show(eligibility({ blockedBy: 'PLAN_OFF' as never }));
    expect(
      (screen.getByRole('button', { name: 'Run Deep research' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe('the choices on the AUTO suggestion card', () => {
  beforeEach(() => {
    chat.createMessage.mockReset().mockResolvedValue({ id: 'new', threadId: 'thread-1' });
    chat.getMessagesPaginated.mockReset().mockResolvedValue({ data: [question], meta: {} });
  });

  it('offers the start card language and date fields, automatic by default', async () => {
    show(eligibility({}));
    expect(screen.getByTestId('deep-scope')).toBeTruthy();
    await screen.findByText(/3 of 5 included jobs left/);
    fireEvent.click(screen.getByRole('button', { name: 'Run Deep research' }));
    await waitFor(() => expect(chat.createMessage).toHaveBeenCalledTimes(1));
    expect(chat.createMessage.mock.calls[0]?.[0]).not.toHaveProperty('languageScope');
    expect(chat.createMessage.mock.calls[0]?.[0]).not.toHaveProperty('dateScope');
  });
});
