import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchSuggestionCard } from '@/components/research/deep/chat/deep-research-suggestion-card';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { ChatMessage } from '@/types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';

const chat = vi.hoisted(() => ({ createMessage: vi.fn(), getMessagesPaginated: vi.fn() }));
const research = vi.hoisted(() => ({ eligibility: vi.fn(), preflight: vi.fn() }));
vi.mock('@/repositories/chat/chat.repository', () => ({ chatRepository: chat }));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: research,
}));
vi.mock('@/lib/i18n', async () => (await import('./deep-chat-i18n.mock')).deepChatI18nModule());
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
    estimatedMaxCostMicroUsd: 0,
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

function show(data: DeepResearchEligibility) {
  const client = new QueryClient();
  client.setQueryData(queryKeys.deepResearch.eligibility(), data);
  research.eligibility.mockResolvedValue(data);
  return render(
    <QueryClientProvider client={client}>
      <DeepResearchSuggestionCard message={message} suggestion={{ suggested: true }} />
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
