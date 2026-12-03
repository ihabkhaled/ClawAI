import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { LiveIntelligenceOverviewPage } from '@/components/marketing/live-intelligence/live-intelligence-overview-page';
import { LiveIntelligencePlatformsPage } from '@/components/marketing/live-intelligence/live-intelligence-platforms-page';
import { ThreadsOverviewPage } from '@/components/marketing/threads/threads-overview-page';
import { LIVE_INTELLIGENCE_MARKETING_CONTENT_BY_LOCALE } from '@/constants/live-intelligence-marketing-content.constants';
import { Locale } from '@/enums/locale.enum';
import { getThreadsMarketingContent } from '@/utilities/threads-marketing-content.utility';

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': 'en' }),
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

vi.mock('next/image', () => ({
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

// An async server component cannot be mounted by the client renderer, and it is not under test.
vi.mock('@/components/marketing/shared/marketing-video-section', () => ({
  MarketingVideoSection: (): null => null,
}));

const live = LIVE_INTELLIGENCE_MARKETING_CONTENT_BY_LOCALE[Locale.EN];
const threads = getThreadsMarketingContent(Locale.EN);

const GLOBALS = readFileSync(resolve(__dirname, '../../../app/globals.css'), 'utf8').replaceAll(
  /\/\*[\s\S]*?\*\//gu,
  '',
);

/** The declarations of every rule written for exactly this selector, joined. */
function declarations(selector: string): string {
  return [...GLOBALS.matchAll(/([^{}]+)\{([^{}]*)\}/gu)]
    .filter(([, list]) => (list ?? '').trim() === selector)
    .map(([, , body]) => body ?? '')
    .join(' ');
}

/**
 * The viewport width says nothing about the room the panel has: the section navigation takes part of
 * it. A `minmax(0, 1fr) auto` grid from 48rem gave the buttons their full width and left the copy 0px
 * at 768. The panel wraps instead, and the copy keeps a readable basis.
 */
describe('editorial call-to-action panel layout', () => {
  it('wraps the buttons under the copy instead of squeezing the copy', () => {
    const panel = declarations('.editorial-comparison__cta');

    expect(panel).toMatch(/display:\s*flex/u);
    expect(panel).toMatch(/flex-wrap:\s*wrap/u);
    expect(panel).not.toMatch(/grid-template-columns/u);
    expect(
      declarations('.editorial-comparison__cta > :not(.editorial-comparison__cta-actions)'),
    ).toMatch(/flex:\s*1 1 18rem/u);
  });
});

/**
 * The `__cta` panel is inverted (ink ground) and lays out two children: copy, then buttons.
 * `__section-heading` is ink-coloured, so on this ground the title cannot be seen, and loose
 * eyebrow/title/sentence children are laid side by side and squeeze each other.
 */
const PANELS = [
  {
    name: 'Live Intelligence overview, closing panel',
    page: LiveIntelligenceOverviewPage,
    title: live.closingTitle,
    copy: [live.closingBody],
  },
  {
    name: 'Live Intelligence platforms, closing panel',
    page: LiveIntelligencePlatformsPage,
    title: live.platformsPage.closingTitle,
    copy: [live.platformsPage.closingBody],
  },
  {
    name: 'Threads overview, announcement panel',
    page: ThreadsOverviewPage,
    title: threads.announcementTitle,
    copy: [threads.announcementBadge, threads.announcementBody],
  },
  {
    name: 'Threads overview, closing panel',
    page: ThreadsOverviewPage,
    title: threads.closingTitle,
    copy: [threads.closingBody],
  },
];

describe.each(PANELS)('$name', ({ page, title, copy }) => {
  it('draws the title in the panel colour and keeps the copy in one grid column', async () => {
    render(await page());
    const heading = screen.getByRole('heading', { level: 2, name: title });
    const panel = heading.closest('.editorial-comparison__cta');

    expect(heading).toHaveClass('editorial-comparison__cta-copy');
    expect(heading).not.toHaveClass('editorial-comparison__section-heading');
    expect(panel?.children).toHaveLength(2);
    expect(panel?.children[0]).toContainElement(heading);
    for (const text of copy) {
      expect(panel?.children[0]).toHaveTextContent(text);
    }
    expect(panel?.children[1]).toHaveClass('editorial-comparison__cta-actions');
  });
});
