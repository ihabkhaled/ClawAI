import { HighlightModelApiStyle, type HighlightPlatformModelRef } from '@claw/shared-types';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AdminHighlightModelChain } from '@/components/admin/highlights/admin-highlight-model-chain';
import { HighlightPolicyChain } from '@/enums/highlight.enum';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import type { GroupedModels } from '@/types/component.types';
import { platformModelCatalog } from '@/utilities/platform-model-chain.utility';

vi.mock('@/lib/i18n/use-translation', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key} ${Object.values(params).join(',')}`;

const GROUPED: GroupedModels[] = [
  {
    provider: 'GEMINI',
    label: 'Google Gemini',
    models: [
      {
        provider: 'GEMINI',
        model: 'gemini-flash',
        displayName: 'Gemini Flash',
        capabilities: [ModelCapabilityBadge.Vision],
      },
      { provider: 'GEMINI', model: 'gemini-words', displayName: 'Gemini Words' },
    ],
  },
  {
    provider: 'OLLAMA',
    label: 'Ollama (Connector)',
    models: [
      {
        provider: 'OLLAMA',
        model: 'gemma4:31b',
        displayName: 'Gemma 4 31B',
        capabilities: [ModelCapabilityBadge.Vision],
      },
    ],
  },
];

const flash: HighlightPlatformModelRef = {
  connector: 'GEMINI',
  model: 'gemini-flash',
  style: HighlightModelApiStyle.OPENAI_COMPAT,
};
const gemma: HighlightPlatformModelRef = {
  connector: 'OLLAMA',
  model: 'gemma4:31b',
  style: HighlightModelApiStyle.OLLAMA,
};
const retired: HighlightPlatformModelRef = { ...flash, model: 'gemini-retired' };

function renderChain(refs: HighlightPlatformModelRef[], chain = HighlightPolicyChain.VISION) {
  const onChange = vi.fn();
  const view = render(
    <AdminHighlightModelChain
      chain={chain}
      titleKey="highlights.admin.visionChain"
      refs={refs}
      catalog={platformModelCatalog(GROUPED, false)}
      onChange={onChange}
      t={t}
    />,
  );
  return { onChange, ...view };
}

describe('AdminHighlightModelChain', () => {
  // rules/71: an admin CHOOSES an existing model. A text box here is the production bug again.
  it('renders no free-text model input, and no request style to choose', () => {
    const { container } = renderChain([flash, gemma]);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(container.querySelectorAll('input, textarea, [contenteditable="true"]')).toHaveLength(0);
    expect(container.textContent).not.toContain('OPENAI_COMPAT');
    expect(container.textContent).not.toContain('chainStyle');
  });

  it('shows one chat picker per saved model and one to add another', () => {
    renderChain([flash, gemma]);
    expect(screen.getByRole('combobox', { name: 'platformModels.position 1' })).toHaveTextContent(
      'Gemini Flash',
    );
    expect(screen.getByRole('combobox', { name: 'platformModels.position 2' })).toHaveTextContent(
      'Gemma 4 31B',
    );
    expect(screen.getByRole('combobox', { name: 'highlights.admin.chainAdd' })).toBeInTheDocument();
  });

  it('writes connector, model and derived style from one choice', () => {
    const { onChange } = renderChain([flash]);
    fireEvent.click(screen.getByRole('combobox', { name: 'platformModels.position 1' }));
    fireEvent.click(screen.getByText('Gemma 4 31B'));
    expect(onChange).toHaveBeenCalledWith(HighlightPolicyChain.VISION, [gemma]);
  });

  it('adds the chosen model, so a chain never holds an empty entry', () => {
    const { onChange } = renderChain([flash]);
    fireEvent.click(screen.getByRole('combobox', { name: 'highlights.admin.chainAdd' }));
    fireEvent.click(screen.getByText('Gemma 4 31B'));
    expect(onChange).toHaveBeenCalledWith(HighlightPolicyChain.VISION, [flash, gemma]);
  });

  it('offers only image-capable models to the frame chain', () => {
    renderChain([flash]);
    fireEvent.click(screen.getByRole('combobox', { name: 'highlights.admin.chainAdd' }));
    expect(screen.queryByText('Gemini Words')).not.toBeInTheDocument();
  });

  it('offers text-only models to the text chain', () => {
    renderChain([flash], HighlightPolicyChain.TEXT);
    fireEvent.click(screen.getByRole('combobox', { name: 'highlights.admin.chainAdd' }));
    expect(screen.getByText('Gemini Words')).toBeInTheDocument();
  });

  it('keeps a saved model that is no longer offered, says so, and changes nothing', () => {
    const { onChange } = renderChain([retired]);
    expect(screen.getByRole('combobox', { name: 'platformModels.position 1' })).toHaveTextContent(
      'gemini-retired',
    );
    expect(screen.getByText('platformModels.unavailableNote')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps at least one model and stops adding at five', () => {
    const { unmount } = renderChain([flash]);
    expect(screen.getByRole('button', { name: 'highlights.admin.chainRemove' })).toBeDisabled();
    unmount();
    renderChain([flash, gemma, flash, gemma, flash]);
    expect(
      screen.queryByRole('combobox', { name: 'highlights.admin.chainAdd' }),
    ).not.toBeInTheDocument();
  });
});
