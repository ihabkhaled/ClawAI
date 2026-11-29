import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightUploadFields } from '@/components/highlights/highlight-upload-fields';
import { englishT, highlightConfig } from '@/utilities/__tests__/highlight-ui.fixture';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

function mount(isAutomatic: boolean): void {
  render(
    <HighlightUploadFields
      idPrefix="test"
      isAutomatic={isAutomatic}
      form={createHighlightForm(highlightConfig(), 'en').publish}
      patch={vi.fn()}
      accounts={[]}
      t={englishT}
    />,
  );
}

const visibilityPicker = (): HTMLElement | null =>
  screen.queryByRole('combobox', { name: englishT('highlights.publish.visibilityLabel') });

describe('HighlightUploadFields visibility', () => {
  it('lets the user choose it for an upload made by hand', () => {
    mount(false);
    expect(visibilityPicker()).toBeInTheDocument();
    expect(
      screen.queryByText(englishT('highlights.publish.autoUploadPrivate')),
    ).not.toBeInTheDocument();
  });

  it('offers no choice for automatic uploads and says they are private', () => {
    mount(true);
    expect(visibilityPicker()).not.toBeInTheDocument();
    expect(screen.getByText(englishT('highlights.publish.autoUploadPrivate'))).toBeInTheDocument();
  });
});
