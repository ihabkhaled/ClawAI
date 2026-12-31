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

  it('never ticks a level the picked model lacks: Instant is what runs, the pick stays', () => {
    options.current = { enabled: true, levels: ['INSTANT'] };
    useComposerEffortStore.setState({ effort: ComposerEffort.HIGH });
    render(<ComposerEffortPanel effortModel={{ provider: 'OPENAI', model: 'm' }} />);

    expect(radio('High')).toHaveAttribute('aria-checked', 'false');
    expect(radio('Instant')).toHaveAttribute('aria-checked', 'true');
    expect(useComposerEffortStore.getState().effort).toBe(ComposerEffort.HIGH);
  });

  it('disables the levels the picked model lacks and keeps the pick', () => {
    options.current = { enabled: true, levels: ['MINIMAL', 'HIGH'] };
    render(<ComposerEffortPanel effortModel={{ provider: 'OPENAI', model: 'm' }} />);

    expect(radio('Max')).toBeDisabled();
    fireEvent.click(radio('High'));
    expect(useComposerEffortStore.getState().effort).toBe(ComposerEffort.HIGH);
  });

  it('ticks the lowest level the model has while nothing is picked, as the server applies it', () => {
    options.current = { enabled: true, levels: ['HIGH', 'LOW', 'MEDIUM'] };
    render(
      <>
        <ComposerPlusMenuEffortItem onClick={vi.fn()} />
        <ComposerEffortPanel effortModel={{ provider: 'OPENAI', model: 'm' }} />
      </>,
    );

    const low = screen.getByRole('radio', { name: /effortLowHint/u });
    expect(low).toHaveAttribute('aria-checked', 'true');
    expect(low).toBeEnabled();
    expect(screen.getByRole('radio', { name: /effortInstant/u })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getAllByText('chat.composerMenu.effortLow')).toHaveLength(2);
    expect(useComposerEffortStore.getState().effort).toBeNull();
  });
});
