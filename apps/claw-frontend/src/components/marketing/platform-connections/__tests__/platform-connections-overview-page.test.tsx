import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlatformConnectionsOverviewPage } from '@/components/marketing/platform-connections/platform-connections-overview-page';
import { PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE } from '@/constants/platform-connections-marketing-content.constants';
import { Locale } from '@/enums/locale.enum';

const requestLocale = vi.hoisted(() => ({ value: 'en' }));

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': requestLocale.value }),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

async function renderPage(locale: string): Promise<void> {
  requestLocale.value = locale;
  render(await PlatformConnectionsOverviewPage());
}

describe('PlatformConnectionsOverviewPage', () => {
  it('renders one h1 with the English title and the honest status line', async () => {
    await renderPage('en');
    const content = PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[Locale.EN];

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(content.title);
    expect(screen.getByRole('note').textContent).toBe(content.statusNote);
  });

  it('shows every section, every step and every question', async () => {
    await renderPage('en');
    const content = PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[Locale.EN];

    for (const heading of [
      content.stepsTitle,
      content.asksTitle,
      content.controlTitle,
      content.everywhereTitle,
      content.limitsTitle,
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeTruthy();
    }
    for (const step of content.steps) {
      expect(screen.getByText(step.title)).toBeTruthy();
    }
    for (const entry of content.faq) {
      expect(screen.getByText(entry.question)).toBeTruthy();
    }
  });

  it('sends the open button to the signed-in connections page in the visitor locale', async () => {
    await renderPage('fr');
    const content = PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[Locale.FR];

    const open = screen.getAllByRole('link', { name: content.openCta })[0];
    expect(open?.getAttribute('href')).toBe('/fr/plugins/connections');
    expect(screen.getAllByRole('heading', { level: 1 })[0]?.textContent).toBe(content.title);
  });

  it('falls back to English for a locale it does not know', async () => {
    await renderPage('xx');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      PLATFORM_CONNECTIONS_MARKETING_CONTENT_BY_LOCALE[Locale.EN].title,
    );
  });
});
