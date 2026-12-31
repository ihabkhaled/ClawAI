import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MessageSquare } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PwaManager } from '@/components/common/pwa-manager';
import { MobileBottomNav } from '@/components/layout/mobile-bottom-nav';
import { TourOffer } from '@/components/tour/tour-offer';
import { APP_VERSION, SIDEBAR_NAV_ITEMS } from '@/constants';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@/repositories/app-version/app-version.repository', () => ({
  appVersionRepository: { deployed: vi.fn(() => Promise.resolve(APP_VERSION)) },
}));
vi.mock('@/hooks/tour/use-tour-offer', () => ({
  useTourOffer: () => ({ offeredTourId: 'x', accept: vi.fn(), decline: vi.fn(), never: vi.fn() }),
}));
vi.mock('@/hooks/tour/use-tour-content', () => ({
  useTourContent: () => ({ ui: {}, tours: { x: { title: 't', description: 'd' } } }),
}));
const tab = { href: '/files', labelKey: 'nav.files', icon: MessageSquare };
const scrollRef = { current: null };
vi.mock('@/hooks/layout/use-mobile-bottom-nav', () => ({
  useMobileBottomNav: () => ({
    chat: undefined,
    items: [tab],
    scrollRef,
    revealFocused: (event: { target: Element }) =>
      event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    toggleSidebar: vi.fn(),
    isSidebarOpen: false,
    isActive: () => false,
  }),
}));
vi.mock('@/hooks/layout/use-drawer-link', () => ({ useDrawerLink: () => ({}) }));

const CLEARANCE = '--rail-obstacle-clearance';

/** A composer 200px tall at the bottom of the screen; jsdom lays nothing out, so boxes are given. */
function placeComposer(): HTMLElement {
  const composer = document.createElement('div');
  composer.setAttribute('data-rail-obstacle', '');
  document.body.append(composer);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    top: window.innerHeight - 200,
    bottom: window.innerHeight,
    left: 0,
    right: 400,
  } as DOMRect);
  return composer;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelector('[data-rail-obstacle]')?.remove();
  document.documentElement.style.removeProperty(CLEARANCE);
});

describe('floating cards stay above the message box', () => {
  it('the install card publishes the clearance it is positioned by', async () => {
    placeComposer();
    render(<PwaManager />);
    fireEvent(window, new Event('beforeinstallprompt'));
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue(CLEARANCE)).toBe('212px'),
    );
  });

  it('the tour offer publishes the clearance and sits above it', async () => {
    placeComposer();
    render(<TourOffer />);
    await waitFor(() =>
      expect(document.documentElement.style.getPropertyValue(CLEARANCE)).toBe('212px'),
    );
    expect(screen.getByTestId('tour-offer').className).toContain(CLEARANCE);
  });
});

describe('bottom bar tabs', () => {
  it('a tab is as wide as its longest word, so a word never breaks', () => {
    render(<MobileBottomNav />);
    const classes = screen.getByRole('listitem').className.split(' ');
    expect(classes).toEqual(expect.arrayContaining(['w-min', 'min-w-20']));
    expect(classes).not.toContain('w-20');
  });

  it('a tab focused by keyboard is scrolled fully into view', () => {
    render(<MobileBottomNav />);
    const link = screen.getByRole('link');
    const reveal = vi.fn();
    link.scrollIntoView = reveal;
    fireEvent.focus(link);
    expect(reveal).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });
});

describe('the Coding Agent menu entry', () => {
  it('stays inside the app shell, so the bottom bar stays', () => {
    const entry = SIDEBAR_NAV_ITEMS.find((item) => item.labelKey === 'nav.codingAgent');
    expect(entry?.href).toBe('/editor-extension');
    const page = resolve(__dirname, '../../../app/(portal)/editor-extension/page.tsx');
    expect(readFileSync(page, 'utf8')).toContain('CodingAgentOverviewPage');
  });
});
