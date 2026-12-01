import { fireEvent, render, screen } from '@testing-library/react';
import { createElement, type HTMLAttributes, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ModelPicker } from '@/components/chat/model-picker';
import type { ModelPickerGroup } from '@/types';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
// What matters of react-virtuoso here: its scroller is focusable (`tabindex="0"`) and takes the
// HTML attributes it is given. The shared test double drops them, so it cannot show this contract.
vi.mock('@/lib/virtuoso', () => ({
  Virtuoso: ({ id, role, ...rest }: HTMLAttributes<HTMLDivElement>): ReactElement =>
    createElement('div', {
      id,
      role,
      'aria-label': rest['aria-label'],
      tabIndex: 0,
      'data-testid': 'scroller',
    }),
}));

const GROUPS: ModelPickerGroup[] = [
  { key: 'OPENAI', label: 'OpenAI', options: [{ value: 'OPENAI::gpt-4.1', label: 'GPT-4.1' }] },
];

// axe on the admin pickers (2026-12-01): `aria-input-field-name` and `aria-required-children`. The
// virtualised scroller is focusable, so it has to BE the listbox: a listbox may only hold options.
describe('ModelPicker listbox semantics', () => {
  it('names the listbox and makes the focusable scroller the listbox itself', () => {
    render(
      <ModelPicker
        groups={GROUPS}
        value={null}
        onChange={vi.fn()}
        ariaLabel="Model"
        placeholder="Auto"
        loadingPlaceholder="Loading"
        emptyPlaceholder="None"
        searchPlaceholder="Search"
        noResultsLabel="No results"
      />,
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Model' }));

    const listbox = screen.getByRole('listbox', { name: 'Model' });

    expect(listbox).toBe(screen.getByTestId('scroller'));
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveAttribute(
      'aria-controls',
      listbox.id,
    );
  });
});
