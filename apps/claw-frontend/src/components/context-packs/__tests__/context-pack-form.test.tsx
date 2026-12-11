import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContextPackForm } from '@/components/context-packs/context-pack-form';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const onSubmit = vi.fn();
const onOpenChange = vi.fn();

const form = (open: boolean): React.ReactElement => (
  <ContextPackForm open={open} onOpenChange={onOpenChange} onSubmit={onSubmit} isPending={false} />
);

const scopeSelect = (): HTMLElement =>
  screen.getByRole('combobox', { name: 'context.scopeOptional' });

const submit = (user: ReturnType<typeof userEvent.setup>): Promise<void> =>
  user.click(screen.getByRole('button', { name: 'context.createPack' }));

describe('ContextPackForm scope', () => {
  beforeEach(() => {
    onSubmit.mockReset();
    onOpenChange.mockReset();
  });

  it('is a select offering exactly the four scopes the API accepts', async () => {
    const user = userEvent.setup();
    render(form(true));

    expect(screen.queryByRole('textbox', { name: 'context.scopeOptional' })).toBeNull();
    await user.click(scopeSelect());

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'memory.scopeUser',
      'memory.scopeWorkspace',
      'memory.scopeProject',
      'memory.scopeThread',
    ]);
  });

  it('sends USER, the API default, when the scope is left alone', async () => {
    const user = userEvent.setup();
    render(form(true));

    await user.type(screen.getByRole('textbox', { name: 'context.name' }), 'Trips');
    await submit(user);

    expect(onSubmit).toHaveBeenCalledWith({ name: 'Trips', scope: 'USER' });
  });

  it('sends the picked scope as the API value, not its label', async () => {
    const user = userEvent.setup();
    render(form(true));

    await user.type(screen.getByRole('textbox', { name: 'context.name' }), 'Trips');
    await user.click(scopeSelect());
    await user.click(screen.getByRole('option', { name: 'memory.scopeProject' }));
    await submit(user);

    expect(onSubmit).toHaveBeenCalledWith({ name: 'Trips', scope: 'PROJECT' });
  });

  it('goes back to USER when the dialog is reopened', async () => {
    const user = userEvent.setup();
    const view = render(form(true));

    await user.click(scopeSelect());
    await user.click(screen.getByRole('option', { name: 'memory.scopeWorkspace' }));
    expect(scopeSelect()).toHaveTextContent('memory.scopeWorkspace');
    view.rerender(form(false));
    view.rerender(form(true));

    expect(scopeSelect()).toHaveTextContent('memory.scopeUser');
  });
});
