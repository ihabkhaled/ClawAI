import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ComposerEffortChip } from '@/components/chat/composer-effort-chip';
import { ComposerEffort } from '@/enums/composer-effort.enum';
import { useComposerEffortStore } from '@/stores/composer-effort.store';
import type { EffortOptions } from '@/types/composer-effort.types';

const options = vi.hoisted(() => ({ current: undefined as EffortOptions | undefined }));

vi.mock('@/hooks/chat/use-effort-options', () => ({
  useEffortOptions: () => options.current,
}));
vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

// The picked effort was only visible inside the "+" menu (QA B6, 2026-12-31).
describe('ComposerEffortChip', () => {
  beforeEach(() => {
    options.current = { enabled: true, levels: ['MINIMAL', 'HIGH'] };
    useComposerEffortStore.setState({ effort: null });
  });

  it('is absent with no pick, at Instant and while the switch is off', () => {
    const { container, rerender } = render(<ComposerEffortChip />);
    expect(container).toBeEmptyDOMElement();

    useComposerEffortStore.setState({ effort: ComposerEffort.INSTANT });
    rerender(<ComposerEffortChip />);
    expect(container).toBeEmptyDOMElement();

    options.current = { enabled: false, levels: [] };
    useComposerEffortStore.setState({ effort: ComposerEffort.HIGH });
    rerender(<ComposerEffortChip />);
    expect(container).toBeEmptyDOMElement();
  });

  it('names the level that will be sent', () => {
    options.current = { enabled: true, levels: ['HIGH'], applied: { MAX: 'HIGH' } };
    useComposerEffortStore.setState({ effort: ComposerEffort.MAX });
    render(<ComposerEffortChip />);

    expect(screen.getByRole('button')).toHaveTextContent('chat.composerMenu.effortHigh');
  });
});
