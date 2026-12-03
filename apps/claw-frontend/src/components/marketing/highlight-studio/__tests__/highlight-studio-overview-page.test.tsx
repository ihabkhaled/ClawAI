import { existsSync, statSync } from 'node:fs';
import path from 'node:path';

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { HighlightStudioOverviewPage } from '@/components/marketing/highlight-studio/highlight-studio-overview-page';
import { HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE } from '@/constants/highlight-studio-marketing-content.constants';
import {
  HIGHLIGHT_STUDIO_HERO_SCREENSHOT,
  HIGHLIGHT_STUDIO_STEP_SCREENSHOTS,
} from '@/constants/highlight-studio-marketing.constants';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';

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

// next/image rewrites `src` to the optimizer URL; the test reads the source file path.
vi.mock('next/image', () => ({
  default: ({
    priority,
    alt,
    ...props
  }: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => (
    <img alt={alt} data-priority={priority === true ? 'true' : 'false'} {...props} />
  ),
}));

const english = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[Locale.EN];
const screenshots = [
  HIGHLIGHT_STUDIO_HERO_SCREENSHOT,
  ...HIGHLIGHT_STUDIO_STEP_SCREENSHOTS.filter((shot) => shot !== null),
];

function screenshotImages(container: HTMLElement): HTMLImageElement[] {
  return [...container.querySelectorAll('img')].filter(
    (image) => image.closest('[data-video-id]') === null,
  );
}

async function renderPage(locale: string): Promise<HTMLElement> {
  requestLocale.value = locale;
  const { container } = render(await HighlightStudioOverviewPage());
  return container;
}

describe('HighlightStudioOverviewPage', () => {
  it('renders one h1 and a heading for every section', async () => {
    await renderPage('en');

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    for (const title of [
      english.stepsTitle,
      english.momentsTitle,
      english.analysisTitle,
      english.outputTitle,
      english.limitsTitle,
      english.faqTitle,
      english.closingTitle,
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }
  });

  it('keeps the closing title readable on the inverted panel', async () => {
    await renderPage('en');
    const closing = screen.getByRole('heading', { level: 2, name: english.closingTitle });

    // `__section-heading` is ink-coloured, and the closing panel's ground is ink.
    expect(closing).toHaveClass('editorial-comparison__cta-copy');
    expect(closing).not.toHaveClass('editorial-comparison__section-heading');
    expect(closing.closest('section')).toHaveClass('editorial-comparison__cta');
  });

  it('lays the closing panel out as two grid children: the copy, then the buttons', async () => {
    await renderPage('en');
    const panel = screen
      .getByRole('heading', { level: 2, name: english.closingTitle })
      .closest('section');

    // The panel lays out two children. Three loose ones (title, sentence, buttons) sit side by side
    // and squeeze the title into a one-word column beside the sentence.
    expect(panel?.children).toHaveLength(2);
    expect(panel?.children[0]).toContainElement(
      screen.getByRole('heading', { level: 2, name: english.closingTitle }),
    );
    expect(panel?.children[0]).toHaveTextContent(english.closingBody);
    expect(panel?.children[1]).toHaveClass('editorial-comparison__cta-actions');
  });

  it('uses the paper-coloured secondary button only inside the inverted closing panel', async () => {
    const container = await renderPage('en');

    // `__cta-secondary` is paper text on a paper border: visible on the ink panel, invisible on
    // the page ground (measured: colour, border and ground all equal, light and dark themes).
    const secondary = [...container.querySelectorAll('.editorial-comparison__cta-secondary')];
    expect(secondary.length).toBeGreaterThan(0);
    for (const link of secondary) {
      expect(link.closest('section.editorial-comparison__cta')).not.toBeNull();
    }
    for (const name of [english.signUpCta, english.howItWorksCta, english.platformsCta]) {
      const [onPaper] = screen.getAllByRole('link', { name });
      expect(onPaper).toHaveClass('editorial-comparison__card-link');
    }
  });

  it('shows real screenshots with alt text and reserved boxes, and no drawing', async () => {
    const container = await renderPage('en');

    // The demo video's poster is decorative (the play button carries the name), so it is not one.
    const images = screenshotImages(container);
    expect(images.map((image) => image.getAttribute('src'))).toEqual(
      screenshots.map((shot) => shot.src),
    );
    expect(images.map((image) => image.getAttribute('alt'))).toEqual([
      english.heroAlt,
      ...english.steps.filter((_, index) => index !== 1).map((step) => step.title),
    ]);
    for (const [index, image] of images.entries()) {
      expect(image).toHaveAttribute('width', String(screenshots[index]?.width));
      expect(image).toHaveAttribute('height', String(screenshots[index]?.height));
    }
    expect(container.querySelectorAll('figure:not([data-video-id]) svg')).toHaveLength(0);
  });

  it('offers the demo as click-to-play: a poster and a button, and no video before the click', async () => {
    const container = await renderPage('en');
    const figure = container.querySelector('[data-video-id="highlight-studio-demo"]');

    expect(figure).not.toBeNull();
    expect(container.querySelectorAll('video')).toHaveLength(0);
    expect(figure?.querySelector('img')).toHaveAttribute(
      'src',
      '/marketing/videos/highlight-studio-demo-poster.jpg',
    );
    expect(figure?.querySelector('img')).toHaveAttribute('loading', 'lazy');

    const title = getTranslation(Locale.EN, 'marketing.videos.local.highlights.title');
    await userEvent.click(screen.getByRole('button', { name: title }));

    const video = container.querySelector('video');
    expect(video?.querySelector('source')).toHaveAttribute(
      'src',
      '/marketing/videos/highlight-studio-demo.mp4',
    );
    expect(video).toHaveAttribute('controls');
  });

  it('tells the video in prose and credits its footage, in the visitor language', async () => {
    await renderPage('de');

    expect(
      screen.getByText(getTranslation(Locale.DE, 'marketing.videos.local.highlights.description')),
    ).toBeInTheDocument();
  });

  it('loads the hero screenshot at once and every step screenshot lazily', async () => {
    const container = await renderPage('en');
    const [hero, ...steps] = screenshotImages(container);

    expect(hero).toHaveAttribute('data-priority', 'true');
    expect(hero).not.toHaveAttribute('loading', 'lazy');
    for (const image of steps) {
      expect(image).toHaveAttribute('loading', 'lazy');
    }
  });

  it('ships every screenshot as a small file in public/', () => {
    for (const shot of screenshots) {
      const file = path.join(process.cwd(), 'public', shot.src);
      expect(existsSync(file), shot.src).toBe(true);
      expect(statSync(file).size, shot.src).toBeLessThan(100 * 1024);
    }
  });

  it('credits the footage and labels the launch for narrated video, in the visitor language', async () => {
    await renderPage('de');
    const german = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[Locale.DE];

    expect(screen.getByText(german.screenshotNote)).toBeInTheDocument();
    expect(german.screenshotNote).toContain('NASA Science');
    expect(screen.getByRole('note')).toHaveTextContent(german.launchNote);
  });

  it('links the calls to action to /highlights, sign-up and the platforms page in the visitor language', async () => {
    await renderPage('ar');
    const arabic = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[Locale.AR];

    for (const link of screen.getAllByRole('link', { name: arabic.openCta })) {
      expect(link).toHaveAttribute('href', '/ar/highlights');
    }
    for (const link of screen.getAllByRole('link', { name: arabic.signUpCta })) {
      expect(link).toHaveAttribute('href', '/ar/register');
    }
    expect(screen.getByRole('link', { name: arabic.platformsCta })).toHaveAttribute(
      'href',
      '/ar/features/live-intelligence/platforms',
    );
    expect(screen.getByRole('link', { name: arabic.howItWorksCta })).toHaveAttribute(
      'href',
      '#how-it-works',
    );
  });

  it('emits FAQPage structured data that matches the questions on the page', async () => {
    const container = await renderPage('ja');
    const japanese = HIGHLIGHT_STUDIO_MARKETING_CONTENT_BY_LOCALE[Locale.JA];

    const scripts = [...container.querySelectorAll('script[type="application/ld+json"]')];
    expect(scripts).toHaveLength(2);
    const data = JSON.parse(scripts[0]?.textContent ?? '{}') as {
      '@graph': Array<{ '@type': string; mainEntity?: Array<{ name: string }> }>;
    };
    const faqPage = data['@graph'].find((node) => node['@type'] === 'FAQPage');
    expect(faqPage?.mainEntity?.map((entry) => entry.name)).toEqual(
      japanese.faq.map((entry) => entry.question),
    );
    for (const entry of japanese.faq) {
      expect(screen.getByText(entry.question)).toBeInTheDocument();
    }
  });

  it('emits VideoObject structured data for the self-hosted demo', async () => {
    const container = await renderPage('fr');

    const data = [...container.querySelectorAll('script[type="application/ld+json"]')]
      .map((script) => script.textContent ?? '')
      .find((text) => text.includes('VideoObject'));

    expect(data).toContain(getTranslation(Locale.FR, 'marketing.videos.local.highlights.title'));
    expect(data).toContain('/marketing/videos/highlight-studio-demo.mp4');
    expect(data).toContain('/marketing/videos/highlight-studio-demo-poster.jpg');
    // The day this video was published, not the day of the first videos on the site.
    expect(data).toContain('"uploadDate":"2026-12-01"');
  });

  it('states no price, no free allowance and no model name', async () => {
    const container = await renderPage('en');
    const alts = [...container.querySelectorAll('img')].map((image) => image.alt).join(' ');
    const text = `${container.textContent ?? ''} ${alts}`;

    expect(text).not.toMatch(/[$€£]\s?\d/u);
    expect(text).not.toMatch(/\d+\s+free (minutes|jobs|clips)/iu);
    expect(text).not.toMatch(/\b(gemini|claude|gpt|grok|llama|deepseek|mistral)\b/iu);
  });
});
