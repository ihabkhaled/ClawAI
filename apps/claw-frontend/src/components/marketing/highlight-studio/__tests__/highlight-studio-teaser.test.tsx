// Rule 66: the page is linked from the pages a visitor reads before it (features hub, homepage,
// pricing, the Live & Video Intelligence page), not only from the footer.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightStudioTeaser } from '@/components/marketing/highlight-studio/highlight-studio-teaser';
import { HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE } from '@/constants/highlight-studio-marketing-content.constants';
import { Locale } from '@/enums/locale.enum';

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const LINKING_PAGES: ReadonlyArray<string> = [
  'app/(marketing)/page.tsx',
  'app/(marketing)/pricing/page.tsx',
  'components/marketing/features/features-capability-cards-section.tsx',
  'components/marketing/live-intelligence/live-intelligence-overview-page.tsx',
];

describe('HighlightStudioTeaser', () => {
  it.each(Object.values(Locale))('%s links to the page in that language', (locale) => {
    const content = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[locale];
    render(<HighlightStudioTeaser locale={locale} />);

    expect(screen.getByRole('heading', { level: 2, name: content.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: content.teaserCta })).toHaveAttribute(
      'href',
      `/${locale}/features/highlight-studio`,
    );
    expect(screen.getByText(content.launchNote)).toBeInTheDocument();
  });

  it.each(LINKING_PAGES)('%s renders the teaser', (file) => {
    const source = readFileSync(path.join(process.cwd(), 'src', file), 'utf8');

    expect(source).toContain('<HighlightStudioTeaser locale={locale} />');
  });
});
