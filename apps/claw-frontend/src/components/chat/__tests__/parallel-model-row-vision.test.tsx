import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ParallelModelRowView } from '@/components/chat/parallel-model-row';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import { CostClass } from '@/enums/router-models.enum';
import type { GroupedModels } from '@/types';

vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const LABEL = 'mediaUi.capability.seesImages';

type Model = GroupedModels['models'][number];

// The row Highlight Studio and chat Compare / Consensus share.
function renderRow(model: Partial<Model>): void {
  render(
    <ParallelModelRowView
      row={{
        kind: 'model',
        model: { provider: 'P', model: 'm', displayName: 'Model M', ...model },
      }}
      isChecked={false}
      isDisabled={false}
      onToggle={vi.fn()}
      lockedLabel="Locked"
    />,
  );
}

describe('ParallelModelRowView: who sees images', () => {
  it('says "Sees images" in words, beside an eye that is hidden from screen readers', () => {
    renderRow({ capabilities: [ModelCapabilityBadge.Vision] });

    const label = screen.getByTestId('model-sees-images');
    expect(label).toHaveTextContent(LABEL);
    expect(label.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    // The words are part of the row's accessible name, so they are heard too.
    expect(screen.getByRole('button')).toHaveAccessibleName(new RegExp(LABEL, 'u'));
  });

  it.each([
    ['no capability list', {}],
    ['other capabilities only', { capabilities: [ModelCapabilityBadge.AudioInput] }],
  ])('says nothing for %s', (_label, model) => {
    renderRow(model);

    expect(screen.queryByTestId('model-sees-images')).toBeNull();
  });

  // The row has no room for the words beside the name (the Compare column is about 260px), so
  // they get a line of their own under the whole row: nothing beside the name loses width to them
  // (inside the name's column a long translation squeezed the size text to two characters).
  it('puts the words on their own line under the row, where nothing clips them', () => {
    renderRow({
      capabilities: [ModelCapabilityBadge.Vision],
      costClass: CostClass.PREMIUM,
      isLocked: true,
      scale: { label: '200K context', title: '200K context' },
    });

    const label = screen.getByTestId('model-sees-images');
    const name = screen.getByText('Model M');
    const line = name.parentElement;
    // The first line holds the name, the size, the cost mark and the plan tag; the label is its
    // sibling below, not a member of any of their columns.
    expect(line).toContainElement(screen.getByTestId('model-scale'));
    expect(line).toContainElement(screen.getByText('Locked'));
    expect(line).not.toContainElement(label);
    expect(label.parentElement).toBe(line?.parentElement);
    expect(label.parentElement).toHaveClass('flex-col', 'flex-1', 'min-w-0');
    expect(name).toHaveClass('min-w-[4rem]');
    expect(label).toHaveClass('whitespace-normal');
    expect(label).not.toHaveClass('truncate-fixed');
    expect(name).toHaveClass('truncate-fixed');
    expect(screen.getByRole('button')).toHaveClass('h-auto', 'min-h-11');
    expect(screen.getByText('Locked')).toBeInTheDocument();
  });
});
