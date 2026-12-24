import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VideoInChatOverviewPage } from '@/components/marketing/video-in-chat/video-in-chat-overview-page';
import { VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE } from '@/constants/video-in-chat-marketing-content.constants';
import {
  VIDEO_IN_CHAT_DRAWN_DEMO,
  VIDEO_IN_CHAT_DRAWN_SHOT,
  VIDEO_IN_CHAT_FILMED_DEMO,
  VIDEO_IN_CHAT_FILMED_SHOT,
} from '@/constants/video-in-chat-marketing.constants';
import { Locale } from '@/enums/locale.enum';

const PUBLIC_DIR = resolve(__dirname, '../../../../../public');

const state = vi.hoisted(() => ({ locale: 'en', launched: false }));

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': state.locale }),
}));
vi.mock('next/navigation', () => ({
  notFound: (): never => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    width,
    height,
  }: {
    src: string;
    alt: string;
    width?: number;
    height?: number;
  }) => <img src={src} alt={alt} width={width} height={height} />,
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
vi.mock('@/constants/video-in-chat-marketing.constants', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    get VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED(): boolean {
      return state.launched;
    },
  };
});

const english = VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[Locale.EN];

beforeEach(() => {
  state.locale = 'en';
  state.launched = false;
});

describe('VideoInChatOverviewPage, not launched', () => {
  it('answers 404 and renders nothing', async () => {
    await expect(VideoInChatOverviewPage()).rejects.toThrow('NEXT_NOT_FOUND');
  });
});

describe('VideoInChatOverviewPage, launched', () => {
  it('renders one h1 and a heading for every section', async () => {
    state.launched = true;
    render(await VideoInChatOverviewPage());

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    for (const title of [
      english.demoTitle,
      english.shotsTitle,
      english.getsTitle,
      english.stepsTitle,
      english.kindsTitle,
      english.honestTitle,
      english.costTitle,
      english.faqTitle,
      english.closingTitle,
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    }
  });

  it('shows both real videos with their spoken words and both screenshots at a fixed size', async () => {
    state.launched = true;
    const { container } = render(await VideoInChatOverviewPage());

    for (const name of [english.filmedDemoTitle, english.drawnDemoTitle]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    for (const demo of [VIDEO_IN_CHAT_FILMED_DEMO, VIDEO_IN_CHAT_DRAWN_DEMO]) {
      expect(screen.getByText(demo.spokenLines[0] ?? '')).toBeInTheDocument();
      expect(existsSync(resolve(PUBLIC_DIR, `.${demo.src}`))).toBe(true);
      expect(existsSync(resolve(PUBLIC_DIR, `.${demo.posterSrc}`))).toBe(true);
    }
    for (const shot of [VIDEO_IN_CHAT_FILMED_SHOT, VIDEO_IN_CHAT_DRAWN_SHOT]) {
      expect(existsSync(resolve(PUBLIC_DIR, `.${shot.src}`))).toBe(true);
    }
    for (const image of container.querySelectorAll('img[src*="card-"]')) {
      expect(image.getAttribute('alt')).not.toBe('');
      expect(Number(image.getAttribute('width'))).toBeGreaterThan(0);
      expect(Number(image.getAttribute('height'))).toBeGreaterThan(0);
    }
  });

  it('renders the German copy for a German visitor', async () => {
    state.launched = true;
    state.locale = 'de';
    render(await VideoInChatOverviewPage());

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[Locale.DE].title,
    );
  });

  it('gives each video its true length in the structured data', async () => {
    state.launched = true;
    const { container } = render(await VideoInChatOverviewPage());
    const json = [...container.querySelectorAll('script[type="application/ld+json"]')]
      .map((script) => script.textContent)
      .join(' ');

    expect(json).toContain('PT10S');
    expect(json).toContain('PT15S');
  });

  it('emits FAQ structured data with the visible questions', async () => {
    state.launched = true;
    const { container } = render(await VideoInChatOverviewPage());
    const json = [...container.querySelectorAll('script[type="application/ld+json"]')]
      .map((script) => script.textContent)
      .join(' ');

    expect(json).toContain('FAQPage');
    for (const entry of english.faq) {
      expect(json).toContain(entry.question);
    }
  });
});
