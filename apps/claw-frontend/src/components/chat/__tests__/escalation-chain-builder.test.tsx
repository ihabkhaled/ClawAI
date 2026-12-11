import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EscalationChainBuilder } from '@/components/chat/escalation-chain-builder';
import type { EscalationChainStep } from '@/types';

vi.mock('@/hooks/chat/use-model-selector', () => ({
  useModelSelector: () => ({
    t: (key: string) => key,
    isLoading: false,
    groupedModels: [],
    groups: [
      {
        key: 'OPENAI',
        label: 'OpenAI',
        options: [
          { value: 'OPENAI::gpt-4.1', label: 'GPT-4.1' },
          { value: 'OPENAI::gpt-mini', label: 'GPT Mini' },
        ],
      },
      {
        key: 'GROK',
        label: 'Grok',
        options: [
          { value: 'GROK::grok-9', label: 'Grok 9', isLocked: true, lockedLabel: 'locked' },
        ],
      },
      {
        key: 'IMAGE_OPENAI',
        label: 'Images',
        options: [{ value: 'IMAGE_OPENAI::dall-e', label: 'DALL-E' }],
      },
    ],
  }),
}));

function renderBuilder(chainModels: EscalationChainStep[] = []) {
  const onAddModel = vi.fn();
  render(
    <EscalationChainBuilder
      chainModels={chainModels}
      onAddModel={onAddModel}
      onRemoveModel={vi.fn()}
      onMoveUp={vi.fn()}
      onMoveDown={vi.fn()}
      selectionError={null}
      t={(key: string) => key}
    />,
  );
  return { onAddModel };
}

const trigger = (): HTMLElement => screen.getByRole('combobox', { name: 'escalation.addModel' });

describe('EscalationChainBuilder model choice', () => {
  it('adds a model through the shared searchable picker', () => {
    const { onAddModel } = renderBuilder();
    fireEvent.click(trigger());
    fireEvent.change(screen.getByRole('textbox', { name: 'chat.modelSelector.search' }), {
      target: { value: 'mini' },
    });
    expect(screen.queryByText('GPT-4.1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('GPT Mini'));

    expect(onAddModel).toHaveBeenCalledWith('OPENAI', 'gpt-mini');
  });

  it('does not offer a model that is already in the chain', () => {
    renderBuilder([{ provider: 'OPENAI', model: 'gpt-4.1' }]);
    fireEvent.click(trigger());

    expect(screen.queryByRole('option', { name: /GPT-4\.1/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /GPT Mini/ })).toBeInTheDocument();
  });

  it('leaves image-only groups out', () => {
    renderBuilder();
    fireEvent.click(trigger());

    expect(screen.queryByText('DALL-E')).not.toBeInTheDocument();
  });

  it('refuses a model outside the plan', () => {
    const { onAddModel } = renderBuilder();
    fireEvent.click(trigger());
    fireEvent.click(screen.getByText('Grok 9'));

    expect(onAddModel).not.toHaveBeenCalled();
  });

  it('stops adding once the chain is full (the primary model is one of the five)', () => {
    renderBuilder(['a', 'b', 'c', 'd'].map((model) => ({ provider: 'OPENAI', model })));

    expect(trigger()).toBeDisabled();
    expect(trigger()).toHaveTextContent('escalation.maxSteps');
  });

  it('still allows the last free step', () => {
    renderBuilder(['a', 'b', 'c'].map((model) => ({ provider: 'OPENAI', model })));

    expect(trigger()).toBeEnabled();
  });
});
