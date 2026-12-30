import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ComposerEffortPanel } from '@/components/chat/composer-effort-panel';
import { ComposerPlusMenuEffortItem } from '@/components/chat/composer-plus-menu-effort-item';
import { ComposerEffort } from '@/enums/composer-effort.enum';
import { useComposerEffortStore } from '@/stores/composer-effort.store';
import type { EffortOptions } from '@/types/composer-effort.types';

const options = vi.hoisted(() => ({ current: undefined as EffortOptions | undefined }));

vi.mock('@/hooks/chat/use-effort-options', () => ({
  useEffortOptions: () => options.current,
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

/** The row whose own label is this level; its hint key only starts the same. */
const radio = (name: string): HTMLElement =>
  screen.getByText(`chat.composerMenu.effort${name}`).closest('button') as HTMLElement;

describe('composer effort menu', () => {
  beforeEach(() => {
    options.current = undefined;
    useComposerEffortStore.setState({ effort: null });
  });

  it('is absent while the server switch is off or not yet known', () => {
    const { container, rerender } = render(<ComposerPlusMenuEffortItem onClick={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();

    options.current = { enabled: false, levels: [] };
    rerender(<ComposerPlusMenuEffortItem onClick={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows Instant before any pick', () => {
    options.current = { enabled: true, levels: ['MINIMAL', 'HIGH'] };
    render(<ComposerPlusMenuEffortItem onClick={vi.fn()} />);
    expect(screen.getByText('chat.composerMenu.effortInstant')).toBeInTheDocument();
  });

  it('disables the levels the picked model lacks and keeps the pick', () => {
    options.current = { enabled: true, levels: ['MINIMAL', 'HIGH'] };
    render(<ComposerEffortPanel effortModel={{ provider: 'OPENAI', model: 'm' }} />);

    expect(radio('Max')).toBeDisabled();
    fireEvent.click(radio('High'));
    expect(useComposerEffortStore.getState().effort).toBe(ComposerEffort.HIGH);
  });
});
