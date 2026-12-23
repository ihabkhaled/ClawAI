import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ComposerPlusMenuConnectionsItem } from '@/components/chat/composer-plus-menu-connections-item';
import { PlatformConnectionsCard } from '@/components/settings/platform-connections-card';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const { available } = vi.hoisted(() => ({ available: vi.fn() }));
vi.mock('@/hooks/plugins/use-platform-connections-available', () => ({
  usePlatformConnectionsAvailable: available,
}));

describe('platform connections entries', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'open').mockReturnValue(null);
  });

  it('Settings links to the connections page for a user whose plan allows plugins', () => {
    available.mockReturnValue(true);
    render(<PlatformConnectionsCard />);
    expect(screen.getByRole('link', { name: 'pluginConnect.settings.open' })).toHaveAttribute(
      'href',
      '/plugins/connections',
    );
  });

  it('Settings draws nothing when plugins are not allowed', () => {
    available.mockReturnValue(false);
    const { container } = render(<PlatformConnectionsCard />);
    expect(container).toBeEmptyDOMElement();
  });

  it('the + menu opens the page in its own tab, without opener access, and closes the menu', () => {
    available.mockReturnValue(true);
    const onDone = vi.fn();
    render(<ComposerPlusMenuConnectionsItem onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: /pluginConnect.menu.label/ }));
    expect(onDone).toHaveBeenCalled();
    expect(window.open).toHaveBeenCalledWith('/plugins/connections', '_blank', 'noopener');
  });

  it('the + menu draws nothing when plugins are not allowed', () => {
    available.mockReturnValue(false);
    const { container } = render(<ComposerPlusMenuConnectionsItem onDone={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
