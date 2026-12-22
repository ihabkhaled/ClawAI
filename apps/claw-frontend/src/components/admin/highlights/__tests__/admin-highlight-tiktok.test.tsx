import { HighlightYoutubeAppState } from '@claw/shared-types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdminHighlightTiktok } from '@/components/admin/highlights/admin-highlight-tiktok';
import { useAdminHighlightTiktok } from '@/hooks/admin/highlights/use-admin-highlight-tiktok';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: englishT, locale: 'en' }) }));
vi.mock('@/repositories/highlights/highlight-admin.repository', () => ({
  highlightAdminRepository: { getTiktokApp: vi.fn(), saveTiktokApp: vi.fn() },
}));

function Harness(): React.ReactElement {
  const tiktok = useAdminHighlightTiktok(englishT);
  return <AdminHighlightTiktok tiktok={tiktok} t={englishT} locale="en" />;
}

afterEach(() => vi.clearAllMocks());

describe('admin TikTok app form', () => {
  it('keeps the saved secret unseen and empty, and saves the switches', async () => {
    const view = {
      state: HighlightYoutubeAppState.READY,
      configured: true,
      missing: [],
      clientKey: 'key-1',
      hasClientSecret: true,
      enabled: true,
      audited: false,
      redirectUri: 'https://claw.example/highlights/tiktok/callback',
      pullUrlPrefix: 'https://claw.example/api/v1/highlights/tiktok/media/',
      updatedAt: null,
    };
    vi.mocked(highlightAdminRepository.getTiktokApp).mockResolvedValue(view);
    vi.mocked(highlightAdminRepository.saveTiktokApp).mockResolvedValue();
    const Wrapper = createHighlightWrapper();
    render(
      <Wrapper>
        <Harness />
      </Wrapper>,
    );
    const secret = await screen.findByLabelText(englishT('highlights.admin.clientSecret'), {
      selector: 'input',
    });
    expect(secret).toHaveValue('');
    expect(secret).toHaveAttribute('type', 'password');

    await userEvent.click(
      screen.getByRole('switch', { name: englishT('highlights.admin.tiktokAudited') }),
    );
    await userEvent.click(screen.getByRole('button', { name: englishT('highlights.admin.save') }));

    await waitFor(() =>
      expect(highlightAdminRepository.saveTiktokApp).toHaveBeenCalledWith({
        clientKey: 'key-1',
        clientSecret: '',
        enabled: true,
        audited: true,
      }),
    );
  });
});
