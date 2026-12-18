import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ReadingTheWebPage } from '@/components/marketing/deep-research/reading-the-web-page';
import { READING_THE_WEB_CONTENT_BY_LOCALE } from '@/constants/deep-research-marketing-content.constants';
import { RESEARCH_BOT_NAME } from '@/constants/deep-research-marketing.constants';
import { PUBLIC_CONTACT_EMAIL } from '@/constants/public-contact.constants';
import { Locale } from '@/enums/locale.enum';

const requestLocale = vi.hoisted(() => ({ value: 'en' }));

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': requestLocale.value }),
}));
vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

describe('ReadingTheWebPage', () => {
  it.each(Object.values(Locale))(
    '%s has one h1, five sections and the removal request link to the company address',
    async (locale) => {
      requestLocale.value = locale;
      const content = READING_THE_WEB_CONTENT_BY_LOCALE[locale];
      render(await ReadingTheWebPage());

      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(5);
      expect(screen.getByRole('link', { name: PUBLIC_CONTACT_EMAIL })).toHaveAttribute(
        'href',
        `mailto:${PUBLIC_CONTACT_EMAIL}?subject=Removal%20request`,
      );
      expect(screen.getByText(content.sections[0]?.body ?? '', { exact: false })).toHaveTextContent(
        RESEARCH_BOT_NAME,
      );
      expect(screen.getByRole('link', { name: content.featuresCta })).toHaveAttribute(
        'href',
        `/${locale}/features`,
      );
    },
  );
});
