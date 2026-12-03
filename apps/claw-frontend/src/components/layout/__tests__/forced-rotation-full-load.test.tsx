import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PasswordRotationBanner } from '@/components/layout/password-rotation-banner';
import { ROUTES } from '@/constants';
import { usePreferenceBootstrap } from '@/hooks/settings/use-preference-bootstrap';

// A full page load mounts the banner (child) and the preference bootstrap (the
// shell above it) in one commit, and React runs the child's effect first. The
// router keeps only the LAST navigation asked for, so whatever the shell does
// after the guard decides where the reader ends up.
const navigations: string[] = [];
const router = {
  replace: (path: string): void => {
    navigations.push(path);
  },
  refresh: (): void => {},
};
const searchParams = new URLSearchParams();
let pathname = '/en/files';
let languagePreference = 'EN';

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => pathname,
  useSearchParams: () => searchParams,
}));
vi.mock('@/hooks/auth/use-current-user', () => ({
  useCurrentUser: () => ({
    user: {
      mustChangePassword: true,
      languagePreference,
      appearancePreference: 'SYSTEM',
      currencyPreferenceMode: 'AUTO',
    },
  }),
}));
vi.mock('@/hooks/display-currency/use-display-currency', () => ({
  useDisplayCurrency: () => ({ currency: 'USD', selectCurrency: vi.fn() }),
}));
vi.mock('@/hooks/use-locale', () => ({ useLocale: () => ({ setLocale: vi.fn() }) }));
vi.mock('@/hooks/use-theme', () => ({ useAppTheme: () => ({ setTheme: vi.fn() }) }));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

function Shell(): React.ReactElement {
  usePreferenceBootstrap();
  return <PasswordRotationBanner />;
}

describe('forced password change on a full page load', () => {
  beforeEach(() => {
    navigations.length = 0;
    pathname = '/en/files';
    languagePreference = 'EN';
  });

  it('ends on the change-password page when the URL is already in the stored language', () => {
    render(<Shell />);

    expect(navigations.at(-1)).toBe(`/en${ROUTES.CHANGE_PASSWORD}`);
  });

  it('ends on the change-password page after the stored language changes the URL', () => {
    languagePreference = 'AR';
    const view = render(<Shell />);

    // The shell's locale switch wins this commit; the guard runs again on the new path.
    pathname = String(navigations.at(-1));
    view.rerender(<Shell />);

    expect(navigations.at(-1)).toBe(`/ar${ROUTES.CHANGE_PASSWORD}`);
  });
});
