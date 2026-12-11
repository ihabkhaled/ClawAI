import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AiActionDialog } from '@/components/ai/ai-action-dialog';
import { AiActionKind } from '@/enums/ai-action-kind.enum';

const state = vi.hoisted(() => ({
  run: vi.fn(),
  isPending: false,
  isLoading: false,
}));

vi.mock('@/hooks/ai-actions/use-run-ai-action', () => ({
  useRunAiAction: () => ({
    result: null,
    run: state.run,
    reset: vi.fn(),
    isPending: state.isPending,
    error: null,
  }),
}));
vi.mock('@/hooks/chat/use-available-models', () => ({
  useAvailableModels: () => ({
    isLoading: state.isLoading,
    groupedModels: [
      {
        provider: 'OPENAI',
        label: 'OpenAI',
        models: [{ provider: 'OPENAI', model: 'gpt-4.1', displayName: 'GPT-4.1' }],
      },
      {
        provider: 'GROK',
        label: 'Grok',
        models: [{ provider: 'GROK', model: 'grok-9', displayName: 'Grok 9', isLocked: true }],
      },
      {
        provider: 'IMAGE_OPENAI',
        label: 'Images',
        models: [{ provider: 'IMAGE_OPENAI', model: 'dall-e', displayName: 'DALL-E' }],
      },
    ],
  }),
}));

function renderDialog(): void {
  render(
    <AiActionDialog
      open
      onClose={vi.fn()}
      actionKind={AiActionKind.SUMMARIZE}
      contextPreview="preview"
      initialContext="context"
      t={(key: string) => key}
    />,
  );
}

const trigger = (): HTMLElement =>
  screen.getByRole('combobox', { name: 'aiActions.dialog.model_label' });

const generate = (): void => {
  fireEvent.click(screen.getByRole('button', { name: 'aiActions.dialog.generate' }));
};

describe('AiActionDialog model choice', () => {
  beforeEach(() => {
    state.run.mockReset();
    state.isPending = false;
    state.isLoading = false;
  });

  it('uses the shared searchable picker, starting on Auto, with no typed model box', () => {
    renderDialog();

    expect(trigger()).toHaveTextContent('chat.modelSelector.autoLabel');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(trigger());

    expect(screen.getByRole('textbox', { name: 'chat.modelSelector.search' })).toBeInTheDocument();
    expect(screen.getByText('GPT-4.1')).toBeInTheDocument();
    expect(screen.getByText('OpenAI')).toBeInTheDocument();
  });

  it('leaves image generators out of the list', () => {
    renderDialog();
    fireEvent.click(trigger());

    expect(screen.queryByText('DALL-E')).not.toBeInTheDocument();
    expect(screen.queryByText('Images')).not.toBeInTheDocument();
  });

  it('sends no preferred model while the choice is Auto', () => {
    renderDialog();
    generate();

    expect(state.run).toHaveBeenCalledWith(
      expect.objectContaining({ preferredModel: undefined, context: 'context' }),
    );
  });

  it('sends the chosen model', () => {
    renderDialog();
    fireEvent.click(trigger());
    fireEvent.click(screen.getByText('GPT-4.1'));

    expect(trigger()).toHaveTextContent('GPT-4.1');
    generate();
    expect(state.run).toHaveBeenCalledWith(
      expect.objectContaining({
        preferredModel: { provider: 'OPENAI', model: 'gpt-4.1', displayName: 'GPT-4.1' },
      }),
    );
  });

  it('refuses a model outside the plan', () => {
    renderDialog();
    fireEvent.click(trigger());

    const locked = screen.getByText('Grok 9').closest('[role="option"]') as HTMLElement;
    expect(locked).toHaveAttribute('aria-disabled', 'true');
    expect(locked).toHaveTextContent('chat.modelSelector.notOnPlan');
    fireEvent.click(locked);

    expect(trigger()).toHaveTextContent('chat.modelSelector.autoLabel');
  });

  it('can go back to Auto after choosing a model', () => {
    renderDialog();
    fireEvent.click(trigger());
    fireEvent.click(screen.getByText('GPT-4.1'));
    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole('option', { name: /chat\.modelSelector\.autoLabel/ }));
    generate();

    expect(state.run).toHaveBeenCalledWith(expect.objectContaining({ preferredModel: undefined }));
  });

  // The list is portalled outside the dialog, and the dialog locks scrolling everywhere
  // that is not part of it.
  it('lets the wheel scroll the list inside the dialog', () => {
    renderDialog();
    fireEvent.click(trigger());
    // jsdom has no layout, so the list is told it has something to scroll.
    const list = screen.getByTestId('model-picker-list');
    list.style.overflowY = 'auto';
    Object.defineProperty(list, 'scrollHeight', { value: 1000 });
    Object.defineProperty(list, 'clientHeight', { value: 300 });

    // `false` means the scroll lock called preventDefault.
    expect(fireEvent.wheel(document.body, { deltaY: 100 })).toBe(false);
    expect(fireEvent.wheel(screen.getByText('GPT-4.1'), { deltaY: 100 })).toBe(true);
  });

  it('is disabled while the models load', () => {
    state.isLoading = true;
    renderDialog();

    expect(trigger()).toBeDisabled();
  });

  it('is disabled while generating', () => {
    state.isPending = true;
    renderDialog();

    expect(trigger()).toBeDisabled();
  });
});
