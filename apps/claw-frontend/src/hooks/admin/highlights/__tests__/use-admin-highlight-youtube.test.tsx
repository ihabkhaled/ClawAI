import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HIGHLIGHT_YOUTUBE_SETUP_STEP_KEYS } from '@/constants/highlight-youtube-app.constants';
import { Locale } from '@/enums/locale.enum';
import { useAdminHighlightYoutube } from '@/hooks/admin/highlights/use-admin-highlight-youtube';
import { createHighlightWrapper } from '@/hooks/highlights/__tests__/highlight-query-wrapper';
import { getTranslation } from '@/lib/i18n/translations';
import { highlightAdminRepository } from '@/repositories/highlights/highlight-admin.repository';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';

vi.mock('@/repositories/highlights/highlight-admin.repository', () => ({
  highlightAdminRepository: {
    getYoutubeApp: vi.fn(async () => ({
      clientId: null,
      hasClientSecret: false,
      redirectUri: 'https://claw.test/highlights/youtube/callback',
      enabled: false,
      updatedAt: null,
    })),
    saveYoutubeApp: vi.fn(async () => {}),
  },
}));
vi.mock('@/utilities/toast.utility', () => ({
  showToast: { success: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe('YouTube app setup', () => {
  // Values copied from the Google console often carry a space or a tab; the server refuses them.
  it('saves a pasted client id and secret without their surrounding whitespace', async () => {
    const { result } = renderHook(() => useAdminHighlightYoutube(englishT), {
      wrapper: createHighlightWrapper(),
    });
    await waitFor(() => expect(result.current.view).not.toBeNull());

    act(() => {
      result.current.setClientId(' 123-abc.apps.googleusercontent.com ');
      result.current.setClientSecret('\tpasted-value ');
      result.current.setEnabled(true);
    });
    act(() => result.current.save());

    await waitFor(() =>
      expect(highlightAdminRepository.saveYoutubeApp).toHaveBeenCalledWith({
        clientId: '123-abc.apps.googleusercontent.com',
        clientSecret: 'pasted-value',
        enabled: true,
      }),
    );
  });

  it('does not accept a secret of only spaces for a new client id', async () => {
    const { result } = renderHook(() => useAdminHighlightYoutube(englishT), {
      wrapper: createHighlightWrapper(),
    });
    await waitFor(() => expect(result.current.view).not.toBeNull());

    act(() => {
      result.current.setClientId('123-abc.apps.googleusercontent.com');
      result.current.setClientSecret('   ');
    });

    expect(result.current.canSave).toBe(false);
  });

  // Connecting asks for both scopes: an owner who declares only the upload one fails verification.
  it.each(Object.values(Locale))('%s names both scopes in the consent screen step', (locale) => {
    const step = getTranslation(locale, HIGHLIGHT_YOUTUBE_SETUP_STEP_KEYS[1] ?? '');

    expect(step).toContain('youtube.upload');
    expect(step).toContain('youtube.readonly');
  });
});
