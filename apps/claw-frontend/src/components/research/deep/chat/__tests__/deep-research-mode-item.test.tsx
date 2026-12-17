import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchSelectItem } from '@/components/research/deep/chat/deep-research-mode-item';
import { DeepResearchPanelOption } from '@/components/research/deep/chat/deep-research-panel-option';
import { Select, SelectContent } from '@/components/ui/select';
import type { DeepResearchEligibility } from '@/types/deep-research.types';

const repo = vi.hoisted(() => ({ eligibility: vi.fn() }));
vi.mock('@/repositories/research/deep-research.repository', () => ({
  deepResearchRepository: repo,
}));
vi.mock('@/lib/i18n', async () => (await import('./deep-chat-i18n.mock')).deepChatI18nModule());

const eligibility = (remaining: number): DeepResearchEligibility => ({
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: 5,
  jobsUsedThisMonth: 5 - remaining,
  estimatedMaxCostMicroUsd: 0,
  pricesSet: true,
  allowance: {
    size: 'STANDARD',
    limit: 5,
    used: 5 - remaining,
    remaining,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 3_000_000,
    exempt: false,
    blockedBy: null,
  },
});

const inClient = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('the Deep research dropdown entries', () => {
  beforeEach(() => repo.eligibility.mockReset());

  it('shows how many jobs are left beside the radio, and picks the mode', async () => {
    repo.eligibility.mockResolvedValue(eligibility(3));
    const onPick = vi.fn();
    inClient(<DeepResearchPanelOption enabled selected={false} disabled={false} onPick={onPick} />);
    const radio = await screen.findByRole('radio', { name: /Deep research/ });
    expect(radio.textContent).toContain('3 of 5 included jobs left this month.');
    radio.click();
    expect(onPick).toHaveBeenCalledWith('DEEP_RESEARCH');
  });

  it('shows the price once the monthly count is used', async () => {
    repo.eligibility.mockResolvedValue(eligibility(0));
    inClient(<DeepResearchPanelOption enabled selected disabled={false} onPick={vi.fn()} />);
    expect((await screen.findByRole('radio')).textContent).toContain(
      'This job costs $1.00 from your credit.',
    );
  });

  it('is absent when the feature is switched off or the surface does not take it', async () => {
    repo.eligibility.mockResolvedValue({
      ...eligibility(3),
      available: false,
      reason: 'SWITCHED_OFF',
    });
    const off = inClient(
      <DeepResearchPanelOption enabled selected={false} disabled={false} onPick={vi.fn()} />,
    );
    await vi.waitFor(() => expect(repo.eligibility).toHaveBeenCalled());
    expect(screen.queryByRole('radio')).toBeNull();
    off.unmount();
    repo.eligibility.mockClear();
    inClient(
      <DeepResearchPanelOption
        enabled={false}
        selected={false}
        disabled={false}
        onPick={vi.fn()}
      />,
    );
    expect(screen.queryByRole('radio')).toBeNull();
    expect(repo.eligibility).not.toHaveBeenCalled();
  });

  it('is the last entry of the select, with the jobs-left caption', async () => {
    repo.eligibility.mockResolvedValue(eligibility(3));
    inClient(
      <Select open value="NONE">
        <SelectContent>
          <DeepResearchSelectItem enabled />
        </SelectContent>
      </Select>,
    );
    const option = await screen.findByRole('option', { name: /Deep research/ });
    expect(option.textContent).toContain('3 of 5 included jobs left this month.');
  });

  it('renders no select entry while the feature is off', async () => {
    repo.eligibility.mockResolvedValue({ ...eligibility(3), reason: 'SWITCHED_OFF' });
    inClient(
      <Select open value="NONE">
        <SelectContent>
          <DeepResearchSelectItem enabled />
        </SelectContent>
      </Select>,
    );
    await vi.waitFor(() => expect(repo.eligibility).toHaveBeenCalled());
    expect(screen.queryByRole('option')).toBeNull();
  });
});
