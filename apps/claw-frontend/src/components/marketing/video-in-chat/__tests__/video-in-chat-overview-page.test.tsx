import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VideoInChatOverviewPage } from '@/components/marketing/video-in-chat/video-in-chat-overview-page';
import { VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE } from '@/constants/video-in-chat-marketing-content.constants';
import { Locale } from '@/enums/locale.enum';

const state = vi.hoisted(() => ({ locale: 'en', launched: false }));

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': state.locale }),
}));
vi.mock('next/navigation', () => ({
  notFound: (): never => {
    throw new Error('NEXT_NOT_FOUND');
  },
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

  it('renders the German copy for a German visitor', async () => {
    state.launched = true;
    state.locale = 'de';
    render(await VideoInChatOverviewPage());

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      VIDEO_IN_CHAT_MARKETING_CONTENT_BY_LOCALE[Locale.DE].title,
    );
  });

  it('emits FAQ structured data with the visible questions', async () => {
    state.launched = true;
    const { container } = render(await VideoInChatOverviewPage());
    const json = container.querySelector('script[type="application/ld+json"]')?.textContent ?? '';

    expect(json).toContain('FAQPage');
    for (const entry of english.faq) {
      expect(json).toContain(entry.question);
    }
  });
});
