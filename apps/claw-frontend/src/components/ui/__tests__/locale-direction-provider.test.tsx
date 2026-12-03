import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Providers } from '@/app/providers';
import { Select, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Direction } from '@/enums/direction.enum';
import { Locale } from '@/enums/locale.enum';
import { en } from '@/lib/i18n/locales/en';

const pathname = vi.fn<() => string>(() => '/');

vi.mock('next/navigation', () => ({
  usePathname: () => pathname(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/common/pwa-manager', () => ({ PwaManager: () => null }));
vi.mock('@/components/common/cross-tab-locale-sync', () => ({
  CrossTabLocaleSync: () => null,
}));
vi.mock('@/lib/theme', () => ({
  ThemeProvider: ({ children }: { children: React.ReactNode }) => children,
}));

function renderApp(locale: Locale): void {
  render(
    <Providers initialLocale={locale} initialDictionary={en}>
      <Tabs defaultValue="a" data-testid="tabs">
        <TabsList>
          <TabsTrigger value="a">A</TabsTrigger>
        </TabsList>
        <TabsContent value="a">content</TabsContent>
      </Tabs>
      <Select>
        <SelectTrigger aria-label="pick">
          <SelectValue placeholder="pick" />
        </SelectTrigger>
      </Select>
    </Providers>,
  );
}

describe('the app root tells every Radix control which way the language reads', () => {
  it.each([Locale.AR, Locale.FA])('lays tabs and selects out right to left in %s', (locale) => {
    pathname.mockReturnValue(`/${locale}/chat`);
    renderApp(locale);

    expect(screen.getByTestId('tabs')).toHaveAttribute('dir', Direction.RTL);
    expect(screen.getByRole('combobox', { name: 'pick' })).toHaveAttribute('dir', Direction.RTL);
  });

  it('stays left to right for a left-to-right language', () => {
    pathname.mockReturnValue('/en/chat');
    renderApp(Locale.EN);

    expect(screen.getByTestId('tabs')).toHaveAttribute('dir', Direction.LTR);
    expect(screen.getByRole('combobox', { name: 'pick' })).toHaveAttribute('dir', Direction.LTR);
  });
});
