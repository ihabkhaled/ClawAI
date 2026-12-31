import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ComposerResearchPanel } from '@/components/chat/composer-research-panel';
import { DeepResearchRefusal } from '@/enums/deep-research.enum';
import { ResearchMode } from '@/enums/research-mode.enum';
import type { DeepResearchEligibility } from '@/types/deep-research.types';

const repository = vi.hoisted(() => ({ eligibility: vi.fn() }));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repository,
}));
vi.mock('@/components/research/deep/deep-research-composer-link', () => ({
  DeepResearchComposerLink: () => null,
}));
vi.mock('@/lib/i18n', async () =>
  (
    await import('@/components/research/deep/chat/__tests__/deep-chat-i18n.mock')
  ).deepChatI18nModule(),
);

const eligible = (over: Partial<DeepResearchEligibility> = {}): DeepResearchEligibility => ({
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: 5,
  jobsUsedThisMonth: 2,
  pricesSet: true,
  allowance: {
    size: 'STANDARD',
    limit: 5,
    used: 2,
    remaining: 3,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 0,
    exempt: false,
    blockedBy: null,
  },
  ...over,
});

const renderPanel = (deepResearch: boolean, onChange = vi.fn()) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ComposerResearchPanel
        value={{ mode: ResearchMode.AUTO }}
        providers={[]}
        isProvidersLoading={false}
        onChange={onChange}
        disabled={false}
        deepResearch={deepResearch}
      />
    </QueryClientProvider>,
  );

describe('the research dropdown with Deep research', () => {
  beforeEach(() => repository.eligibility.mockReset());

  it('shows Deep research as the last entry, with how many are left', async () => {
    repository.eligibility.mockResolvedValue(eligible());
    renderPanel(true);
    const option = await screen.findByTestId('deep-research-option');
    expect(option.textContent).toContain('Deep research');
    expect(option.textContent).toContain('3 of 5 included jobs left this month.');
    // The last of the mode list (the provider list below it is a second group).
    const modes = within(screen.getAllByRole('radiogroup')[0] as HTMLElement).getAllByRole('radio');
    expect(modes).toHaveLength(6);
    expect(modes.at(-1)).toBe(option);
  });

  it('picks the mode when clicked', async () => {
    repository.eligibility.mockResolvedValue(eligible());
    const onChange = vi.fn();
    renderPanel(true, onChange);
    fireEvent.click(await screen.findByTestId('deep-research-option'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ mode: ResearchMode.DEEP }));
  });

  it('is absent when the feature is switched off, so nothing changes in production', async () => {
    repository.eligibility.mockResolvedValue(
      eligible({ reason: DeepResearchRefusal.SWITCHED_OFF }),
    );
    renderPanel(true);
    await waitFor(() => expect(repository.eligibility).toHaveBeenCalled());
    expect(screen.queryByTestId('deep-research-option')).toBeNull();
  });

  it('is absent, and asks nothing, on a surface whose backend does not take the mode', () => {
    renderPanel(false);
    expect(repository.eligibility).not.toHaveBeenCalled();
    expect(screen.queryByTestId('deep-research-option')).toBeNull();
  });

  it('shows the price once the monthly count is used', async () => {
    repository.eligibility.mockResolvedValue(
      eligible({
        allowance: {
          size: 'STANDARD',
          limit: 5,
          used: 5,
          remaining: 0,
          priceMicroUsd: 1_000_000,
          creditAvailableMicroUsd: 3_000_000,
          exempt: false,
          blockedBy: null,
        },
      }),
    );
    renderPanel(true);
    expect((await screen.findByTestId('deep-research-option')).textContent).toContain(
      'This job costs $1.00 from your credit.',
    );
  });

  it('shows why it is not available and cannot be picked', async () => {
    repository.eligibility.mockResolvedValue(
      eligible({
        allowance: {
          size: 'STANDARD',
          limit: 5,
          used: 0,
          remaining: 5,
          priceMicroUsd: 1_000_000,
          creditAvailableMicroUsd: 0,
          exempt: false,
          blockedBy: 'EMAIL_NOT_VERIFIED' as never,
        },
      }),
    );
    renderPanel(true);
    const option = await screen.findByTestId('deep-research-option');
    expect(option.textContent).toContain('Verify your email first');
    expect(option.hasAttribute('disabled')).toBe(true);
  });
});

describe('the optional focus box', () => {
  beforeEach(() => repository.eligibility.mockReset().mockResolvedValue(eligible()));

  const withMode = (mode: ResearchMode, deepResearch: boolean, onChange = vi.fn()) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ComposerResearchPanel
          value={{ mode, focus: 'old' }}
          providers={[]}
          isProvidersLoading={false}
          onChange={onChange}
          disabled={false}
          deepResearch={deepResearch}
        />
      </QueryClientProvider>,
    );

  it('shows under the entry once Deep research is picked and passes what is typed', () => {
    const onChange = vi.fn();
    withMode(ResearchMode.DEEP, true, onChange);
    const box = screen.getByTestId('deep-research-focus');
    fireEvent.change(box, { target: { value: 'only European sources' } });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ mode: ResearchMode.DEEP, focus: 'only European sources' }),
    );
  });

  it('is absent for any other mode and on a surface that does not offer Deep research', () => {
    withMode(ResearchMode.AUTO, true);
    expect(screen.queryByTestId('deep-research-focus')).toBeNull();
  });

  it('is absent when the surface does not take the mode', () => {
    withMode(ResearchMode.DEEP, false);
    expect(screen.queryByTestId('deep-research-focus')).toBeNull();
  });
});

describe('the language and date choices', () => {
  beforeEach(() => repository.eligibility.mockReset().mockResolvedValue(eligible()));

  const withMode = (mode: ResearchMode, onChange = vi.fn()) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ComposerResearchPanel
          value={{ mode }}
          providers={[]}
          isProvidersLoading={false}
          onChange={onChange}
          disabled={false}
          deepResearch
        />
      </QueryClientProvider>,
    );

  it('are the start card fields, shown once Deep research is picked', () => {
    const onChange = vi.fn();
    withMode(ResearchMode.DEEP, onChange);
    expect(screen.getByTestId('deep-scope')).toBeTruthy();
    expect(screen.getByTestId('deep-language-scope')).toBeTruthy();
    expect(screen.getByTestId('deep-date-scope')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('are absent on any other mode', () => {
    withMode(ResearchMode.AUTO);
    expect(screen.queryByTestId('deep-scope')).toBeNull();
  });
});
