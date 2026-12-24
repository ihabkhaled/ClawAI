import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SIDEBAR_DRAWER_HISTORY_KEY } from '@/constants/sidebar-drawer.constants';
import { useDrawerBackButton } from '@/hooks/layout/use-drawer-back-button';
import { useDrawerLink } from '@/hooks/layout/use-drawer-link';
import { useSidebarStore } from '@/stores/sidebar.store';

vi.mock('@/hooks/common/use-app-pathname', () => ({ useAppPathname: () => '/chat' }));

const ROUTER_STATE = { __NA: true, tree: 'chat' };

function setRail(isRail: boolean): void {
  vi.stubGlobal('matchMedia', () => ({ matches: isRail }));
}

function renderBackButton(): { unmount: () => void } {
  return renderHook(() => {
    const { isOpen, close } = useSidebarStore();
    useDrawerBackButton(isOpen, close);
  });
}

function isDrawerEntry(): boolean {
  return window.history.state?.[SIDEBAR_DRAWER_HISTORY_KEY] === true;
}

beforeEach(() => {
  useSidebarStore.setState({ isOpen: false });
  window.history.pushState(ROUTER_STATE, '', '/chat');
  setRail(false);
});
afterEach(() => vi.unstubAllGlobals());

describe('the open menu and the Back button', () => {
  it('closes the menu on Back and stays on the page', async () => {
    renderBackButton();
    act(() => useSidebarStore.getState().open());
    expect(window.history.state).toEqual({ ...ROUTER_STATE, [SIDEBAR_DRAWER_HISTORY_KEY]: true });

    act(() => window.history.back());

    await waitFor(() => expect(useSidebarStore.getState().isOpen).toBe(false));
    expect(window.history.state).toEqual(ROUTER_STATE);
    expect(window.location.pathname).toBe('/chat');
  });

  it('takes its history entry out again when the menu is closed another way', async () => {
    renderBackButton();
    act(() => useSidebarStore.getState().open());
    act(() => useSidebarStore.getState().close());

    await waitFor(() => expect(window.history.state).toEqual(ROUTER_STATE));
  });

  it('does not step back after a menu link replaced the entry with its page', async () => {
    renderBackButton();
    act(() => useSidebarStore.getState().open());
    window.history.replaceState({ __NA: true, tree: 'files' }, '', '/files');
    const back = vi.spyOn(window.history, 'back');

    act(() => useSidebarStore.getState().close());

    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/files');
    back.mockRestore();
  });

  it('adds no history entry when the menu is a permanent rail', () => {
    setRail(true);
    renderBackButton();
    act(() => useSidebarStore.getState().open());

    expect(isDrawerEntry()).toBe(false);
  });
});

describe('a menu link', () => {
  function click(href: string): { replace: boolean; prevented: boolean } {
    const { result } = renderHook(() => useDrawerLink(href));
    const preventDefault = vi.fn();
    const { replace } = result.current;
    act(() => result.current.onClick({ preventDefault } as never));
    return { replace, prevented: preventDefault.mock.calls.length > 0 };
  }

  it('takes over the drawer entry when it leads to another page', () => {
    useSidebarStore.setState({ isOpen: true });
    expect(click('/files')).toEqual({ replace: true, prevented: false });
  });

  it('only closes the drawer when it leads to the page already open', () => {
    useSidebarStore.setState({ isOpen: true });
    expect(click('/chat')).toEqual({ replace: true, prevented: true });
    expect(useSidebarStore.getState().isOpen).toBe(false);
  });

  it('is an ordinary link while the drawer is closed, and always on a rail', () => {
    expect(click('/chat')).toEqual({ replace: false, prevented: false });
    setRail(true);
    useSidebarStore.setState({ isOpen: true });
    expect(click('/chat')).toEqual({ replace: false, prevented: false });
  });
});
