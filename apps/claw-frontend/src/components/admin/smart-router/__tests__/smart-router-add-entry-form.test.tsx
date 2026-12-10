import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SmartRouterAddEntryForm } from '@/components/admin/smart-router/smart-router-add-entry-form';
import { RouterProvider } from '@/enums/router-configuration.enum';

const t = (key: string): string => key;

// The model field is the shared chat picker over the real catalog, not free
// text, so the catalog is stubbed here.
vi.mock('@/hooks/admin/use-smart-router-selectable-deployments', () => ({
  useSmartRouterSelectableDeployments: () => ({
    deployments: [
      {
        id: 'dep-1',
        provider: RouterProvider.ANTHROPIC,
        providerModelId: 'claude-sonnet-4-5',
        isValidated: true,
      },
    ],
    isLoading: false,
    isError: false,
  }),
}));

describe('SmartRouterAddEntryForm', () => {
  it('does not call onAdd when the model alias is blank', async () => {
    const onAdd = vi.fn();
    const user = userEvent.setup();
    render(<SmartRouterAddEntryForm onAdd={onAdd} isPending={false} t={t} />);

    await user.click(screen.getByRole('button', { name: 'smartRouterAdmin.entryForm.submit' }));

    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText('smartRouterAdmin.entryForm.validationError')).toBeInTheDocument();
  });

  it('submits with the selected model and parsed triggers', async () => {
    const onAdd = vi.fn();
    const user = userEvent.setup();
    render(<SmartRouterAddEntryForm onAdd={onAdd} isPending={false} t={t} />);

    await user.click(
      screen.getByRole('combobox', { name: 'smartRouterAdmin.entryForm.modelAlias' }),
    );
    await user.click(screen.getByText('claude-sonnet-4-5'));
    await user.type(
      screen.getByLabelText('smartRouterAdmin.entryForm.triggers'),
      'timeout, low_confidence',
    );
    await user.click(screen.getByRole('button', { name: 'smartRouterAdmin.entryForm.submit' }));

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0]?.[0]).toMatchObject({
      provider: RouterProvider.ANTHROPIC,
      modelAlias: 'claude-sonnet-4-5',
      triggers: ['timeout', 'low_confidence'],
    });
  });

  // rules/71: the deployment is part of choosing the model, never a typed id.
  it('has no box for a deployment id: choosing the model binds it', async () => {
    const onAdd = vi.fn();
    const user = userEvent.setup();
    render(<SmartRouterAddEntryForm onAdd={onAdd} isPending={false} t={t} />);

    expect(
      screen.queryByLabelText('smartRouterAdmin.entryForm.deploymentId'),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('combobox', { name: 'smartRouterAdmin.entryForm.modelAlias' }),
    );
    await user.click(screen.getByText('claude-sonnet-4-5'));
    await user.click(screen.getByRole('button', { name: 'smartRouterAdmin.entryForm.submit' }));

    expect(onAdd.mock.calls[0]?.[0]).toMatchObject({ deploymentId: 'dep-1' });
  });

  it('disables the submit button while pending', () => {
    render(<SmartRouterAddEntryForm onAdd={vi.fn()} isPending t={t} />);
    expect(
      screen.getByRole('button', { name: 'smartRouterAdmin.entryForm.submit' }),
    ).toBeDisabled();
  });
});
