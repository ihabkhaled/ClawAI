import {
  type HighlightYoutubeAccountView,
  HighlightYoutubeAccountStatus,
  HighlightYoutubeAvailability,
  type ProductFeature,
} from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { YoutubeConnectionCard } from '@/components/highlights/youtube-connection-card';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/hooks/feature-access/use-feature-access', async () => {
  const { allowedFeatureAccess } = await import('@/test/fixtures/feature-access.fixture');
  return { useFeatureAccess: (feature: ProductFeature) => allowedFeatureAccess(feature) };
});
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/hooks/auth/use-permissions', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/repositories/highlights/highlight-youtube.repository', () => ({
  highlightYoutubeRepository: { listAccounts: vi.fn() },
}));

const GRANTED_LINE = 'Optional extra permission granted: download of your public YouTube videos';

function account(
  overrides: Partial<HighlightYoutubeAccountView> = {},
): HighlightYoutubeAccountView {
  return {
    id: 'acc-1',
    channelId: 'c',
    channelTitle: 'My channel',
    status: HighlightYoutubeAccountStatus.ACTIVE,
    connectedAt: '2026-12-02T00:00:00.000Z',
    ...overrides,
  };
}

function listAccountsAs(...items: HighlightYoutubeAccountView[]): void {
  vi.mocked(highlightYoutubeRepository.listAccounts).mockResolvedValue({
    availability: HighlightYoutubeAvailability.AVAILABLE,
    items,
  });
}

function mount(): void {
  const Wrapper = createHighlightWrapper();
  render(
    <Wrapper>
      <YoutubeConnectionCard />
    </Wrapper>,
  );
}

beforeEach(() => {
  listAccountsAs(account());
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('the YouTube connection card before the Google app is set up', () => {
  it('gives an admin a setup link tall enough to tap on a phone', async () => {
    vi.mocked(highlightYoutubeRepository.listAccounts).mockResolvedValue({
      availability: HighlightYoutubeAvailability.NOT_CONFIGURED,
      items: [],
    });
    mount();

    const link = await screen.findByRole('link', { name: 'Set up the Google app' });

    expect(link).toHaveClass('touch:min-h-11', 'touch:inline-flex', 'touch:items-center');
  });
});

describe('the YouTube connection card and the experimental download permission', () => {
  it('shows one small line when the channel granted the permission', async () => {
    listAccountsAs(account({ downloadScopeGranted: true }));
    mount();

    await screen.findByText('My channel');

    expect(screen.getByText(new RegExp(GRANTED_LINE))).toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(GRANTED_LINE))).toHaveLength(1);
  });

  it('shows nothing about it when it was not granted', async () => {
    listAccountsAs(account({ downloadScopeGranted: false }));
    mount();

    await screen.findByText('My channel');

    expect(screen.queryByText(new RegExp(GRANTED_LINE))).not.toBeInTheDocument();
  });

  it('shows nothing about it for an older server that sends no such field', async () => {
    mount();

    await screen.findByText('My channel');

    expect(screen.queryByText(new RegExp(GRANTED_LINE))).not.toBeInTheDocument();
  });
});
