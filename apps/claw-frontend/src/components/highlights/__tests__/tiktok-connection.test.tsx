import {
  HighlightYoutubeAccountStatus,
  HighlightYoutubeAvailability,
  type ProductFeature,
} from '@claw/shared-types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TiktokCallbackView } from '@/components/highlights/tiktok-callback-view';
import { TiktokConnectionCard } from '@/components/highlights/tiktok-connection-card';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

const replace = vi.fn();
let query = '';

vi.mock('@/hooks/feature-access/use-feature-access', async () => {
  const { allowedFeatureAccess } = await import('@/test/fixtures/feature-access.fixture');
  return { useFeatureAccess: (feature: ProductFeature) => allowedFeatureAccess(feature) };
});
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/hooks/auth/use-permissions', () => ({ usePermissions: () => ({ can: () => false }) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock('@/repositories/highlights/highlight-tiktok.repository', () => ({
  highlightTiktokRepository: {
    listAccounts: vi.fn(),
    completeOauth: vi.fn(),
    disconnect: vi.fn(),
  },
}));

const ACCOUNT = {
  id: 'acc-1',
  nickname: 'Clip Maker',
  status: HighlightYoutubeAccountStatus.ACTIVE,
  connectedAt: '2026-12-22T00:00:00.000Z',
};

afterEach(() => {
  vi.clearAllMocks();
  query = '';
});

describe('TikTok connection', () => {
  it('disconnects only after the user confirms', async () => {
    vi.mocked(highlightTiktokRepository.listAccounts).mockResolvedValue({
      availability: HighlightYoutubeAvailability.AVAILABLE,
      items: [ACCOUNT],
    });
    const Wrapper = createHighlightWrapper();
    render(
      <Wrapper>
        <TiktokConnectionCard />
      </Wrapper>,
    );
    await userEvent.click(
      await screen.findByRole('button', { name: englishT('highlights.tiktok.disconnect') }),
    );
    expect(highlightTiktokRepository.disconnect).not.toHaveBeenCalled();
    expect(
      screen.getByText(englishT('highlights.tiktok.disconnectDescription')),
    ).toBeInTheDocument();
    const confirm = screen
      .getAllByRole('button', { name: englishT('highlights.tiktok.disconnect') })
      .at(-1);
    await userEvent.click(confirm as HTMLElement);
    await waitFor(() => expect(highlightTiktokRepository.disconnect).toHaveBeenCalledWith('acc-1'));
  });

  it('posts the callback code and state exactly once, even in Strict Mode', async () => {
    query = 'code=the-code&state=the-state';
    vi.mocked(highlightTiktokRepository.completeOauth).mockResolvedValue(ACCOUNT);
    const Wrapper = createHighlightWrapper();
    render(
      <StrictMode>
        <Wrapper>
          <TiktokCallbackView />
        </Wrapper>
      </StrictMode>,
    );
    await screen.findByText(
      englishT('highlights.tiktok.callbackConnected', { nickname: 'Clip Maker' }),
    );
    expect(replace).toHaveBeenCalledWith('/highlights/tiktok/callback');
    expect(highlightTiktokRepository.completeOauth).toHaveBeenCalledTimes(1);
    expect(highlightTiktokRepository.completeOauth).toHaveBeenCalledWith({
      code: 'the-code',
      state: 'the-state',
    });
  });
});
