import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import AuthLayout from '@/app/(auth)/layout';
import { APP_VERSION } from '@/constants';
import { Locale } from '@/enums/locale.enum';
import { LocaleProvider } from '@/lib/i18n';
import { en } from '@/lib/i18n/locales/en';

// An async server component; its split is covered by public-dictionary.test.ts.
vi.mock('@/components/common/signed-in-dictionary', () => ({
  SignedInDictionary: ({ children }: { children: React.ReactNode }) => children,
}));

describe('AuthLayout', () => {
  it('shows the canonical app version on every authentication page', () => {
    render(
      <LocaleProvider initialLocale={Locale.EN} initialDictionary={en}>
        <AuthLayout>
          <main>Authentication page</main>
        </AuthLayout>
      </LocaleProvider>,
    );

    expect(screen.getByTestId('app-version')).toHaveTextContent(`v${APP_VERSION}`);
    expect(screen.getByTestId('app-version')).toHaveAttribute('title', `ClawAI v${APP_VERSION}`);
  });
});
