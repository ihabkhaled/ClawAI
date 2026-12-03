import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { usePreferenceBootstrap } from '@/hooks/settings/use-preference-bootstrap';

const replaceLocale = vi.fn();
const setLocale = vi.fn();
let pathname = '/ar/threads/review/pub-1';

vi.mock('@/hooks/auth/use-current-user', () => ({
  useCurrentUser: () => ({
    user: {
      languagePreference: 'EN',
      appearancePreference: 'SYSTEM',
      currencyPreferenceMode: 'AUTO',
    },
  }),
}));
vi.mock('@/hooks/display-currency/use-display-currency', () => ({
  useDisplayCurrency: () => ({ currency: 'USD', selectCurrency: vi.fn() }),
}));
vi.mock('@/hooks/use-locale', () => ({ useLocale: () => ({ setLocale }) }));
vi.mock('@/hooks/use-locale-navigation', () => ({
  useLocaleNavigation: () => ({ pathname, replaceLocale }),
}));
vi.mock('@/hooks/use-theme', () => ({ useAppTheme: () => ({ setTheme: vi.fn() }) }));

describe('usePreferenceBootstrap locale', () => {
  beforeEach(() => {
    replaceLocale.mockReset();
    setLocale.mockReset();
  });

  it.each(['/ar/threads/review/pub-1', '/ar/threads/my/suggestions'])(
    'keeps the URL locale on %s although the stored language is English',
    (path) => {
      pathname = path;
      renderHook(() => usePreferenceBootstrap());
      expect(replaceLocale).not.toHaveBeenCalled();
      expect(setLocale).not.toHaveBeenCalled();
    },
  );

  // A same-language replace is not a no-op: it overrides a redirect asked for in
  // the same commit (the forced password change was lost that way).
  it('does not navigate when the address is already in the stored language', () => {
    pathname = '/en/files';
    renderHook(() => usePreferenceBootstrap());
    expect(replaceLocale).not.toHaveBeenCalled();
    expect(setLocale).toHaveBeenCalledWith('en');
  });

  it('still applies the stored language on other portal routes', () => {
    pathname = '/ar/chat';
    renderHook(() => usePreferenceBootstrap());
    expect(replaceLocale).toHaveBeenCalledWith('en');
  });
});
