import { HighlightVisibility } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { HighlightUploadFields } from '@/components/highlights/highlight-upload-fields';
import { englishT, highlightConfig } from '@/utilities/__tests__/highlight-ui.fixture';
import { createHighlightForm } from '@/utilities/highlight-wizard.utility';

function mount(isAutomatic: boolean, visibility = HighlightVisibility.PRIVATE): void {
  render(
    <HighlightUploadFields
      idPrefix="test"
      isAutomatic={isAutomatic}
      form={{ ...createHighlightForm(highlightConfig(), 'en').publish, visibility }}
      patch={vi.fn()}
      accounts={[]}
      t={englishT}
    />,
  );
}

const visibilityPicker = (): HTMLElement =>
  screen.getByRole('combobox', { name: englishT('highlights.publish.visibilityLabel') });

const publicNote = (): HTMLElement | null =>
  screen.queryByText(englishT('highlights.publish.autoUploadPublicNote'));

describe('HighlightUploadFields visibility', () => {
  it('lets the user choose it for an upload made by hand', () => {
    mount(false);
    expect(visibilityPicker()).toBeInTheDocument();
    expect(
      screen.queryByText(englishT('highlights.publish.autoUploadVisibilityHint')),
    ).not.toBeInTheDocument();
  });

  it('lets the user choose it for automatic uploads too, private by default', () => {
    mount(true);
    expect(visibilityPicker()).toHaveTextContent('Private');
    expect(
      screen.getByText(englishT('highlights.publish.autoUploadVisibilityHint')),
    ).toBeInTheDocument();
    expect(publicNote()).not.toBeInTheDocument();
  });

  it('warns clearly when automatic uploads will be public', () => {
    mount(true, HighlightVisibility.PUBLIC);
    expect(publicNote()).toBeInTheDocument();
    expect(visibilityPicker()).toHaveAccessibleDescription(
      `${englishT('highlights.publish.autoUploadVisibilityHint')} ${englishT(
        'highlights.publish.autoUploadPublicNote',
      )}`,
    );
  });

  it('keeps that warning to automatic uploads', () => {
    mount(false, HighlightVisibility.PUBLIC);
    expect(publicNote()).not.toBeInTheDocument();
  });
});
