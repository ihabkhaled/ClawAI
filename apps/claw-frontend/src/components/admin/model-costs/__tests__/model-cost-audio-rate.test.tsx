import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ModelCostEditForm } from '@/components/admin/model-costs/model-cost-edit-form';
import { ModelCostTable } from '@/components/admin/model-costs/model-cost-table';
import { ModelBillingMode, ModelBillingSource } from '@/enums/model-billing.enum';
import { ModelPricingSource } from '@/enums/model-pricing-source.enum';
import { CostClass } from '@/enums/router-models.enum';
import type { ModelCostCatalogRow } from '@/types/model-cost.types';

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}:${JSON.stringify(params)}`;

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t, locale: 'en', dir: 'ltr' }),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const row = (overrides: Partial<ModelCostCatalogRow> = {}): ModelCostCatalogRow => ({
  provider: 'GEMINI',
  modelKey: 'gemini-2.5-flash-lite',
  displayName: null,
  pricingSource: ModelPricingSource.PUBLISHED,
  inputPerMillionMicroUsd: 100_000,
  outputPerMillionMicroUsd: 400_000,
  cachedInputPerMillionMicroUsd: 10_000,
  audioInputPerMillionMicroUsd: 300_000,
  costClass: 'CHEAP',
  isAdminOverride: false,
  version: 3,
  lastVerifiedAt: null,
  ...overrides,
});

const billing = {
  mode: ModelBillingMode.CREDIT,
  source: ModelBillingSource.CONNECTOR,
  connectorId: 'c1',
};

function cellsOf(container: HTMLElement, header: string): string[] {
  const table = container.querySelector('table') as HTMLTableElement;
  const headers = [...table.querySelectorAll('thead th')].map((cell) => cell.textContent);
  const column = headers.indexOf(header);
  return [...table.querySelectorAll('tbody tr')].map(
    (tableRow) => tableRow.querySelectorAll('td')[column]?.textContent ?? '',
  );
}

describe('ModelCostTable audio input column', () => {
  it('shows the audio rate as dollars, and "No rate" when the model has none', () => {
    const { container } = render(
      <ModelCostTable
        rows={[
          row(),
          row({ modelKey: 'gpt-4o', audioInputPerMillionMicroUsd: null }),
          row({ modelKey: 'old-service-row', audioInputPerMillionMicroUsd: undefined }),
        ]}
        onEdit={vi.fn()}
        resolveBilling={() => billing}
        t={t}
      />,
    );

    expect(cellsOf(container, 'adminModelCosts.table.audioInputRate')).toEqual([
      '$0.30',
      'adminModelCosts.table.noRate',
      'adminModelCosts.table.noRate',
    ]);
  });

  it('never shows a missing audio rate as $0.00', () => {
    const { container } = render(
      <ModelCostTable
        rows={[row({ audioInputPerMillionMicroUsd: null })]}
        onEdit={vi.fn()}
        resolveBilling={() => billing}
        t={t}
      />,
    );
    const table = container.querySelector('table') as HTMLTableElement;
    expect(within(table).queryByText('$0.00')).not.toBeInTheDocument();
  });
});

describe('ModelCostEditForm cached audio input rate', () => {
  const submitted = async (
    source: ModelCostCatalogRow,
    edit?: (field: HTMLElement) => Promise<void>,
  ): Promise<ReturnType<typeof vi.fn>> => {
    const onSubmit = vi.fn();
    render(
      <ModelCostEditForm
        row={source}
        isSubmitting={false}
        submitError={null}
        onCancel={vi.fn()}
        onSubmit={onSubmit}
        t={t}
      />,
    );
    await edit?.(screen.getByLabelText('adminModelCosts.form.cachedAudioInputRate'));
    await userEvent.click(screen.getByRole('button', { name: 'adminModelCosts.form.publish' }));
    return onSubmit;
  };

  it('is prefilled with the row rate and publishes it unchanged', async () => {
    const onSubmit = await submitted(row({ cachedAudioInputPerMillionMicroUsd: 30_000 }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ cachedAudioInputPerMillionMicroUsd: 30_000 }),
    );
  });

  it('publishes the typed rate as integer micro-USD', async () => {
    const onSubmit = await submitted(row(), (field) => userEvent.type(field, '0.05'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ cachedAudioInputPerMillionMicroUsd: 50_000 }),
    );
  });

  it('publishes null, never 0, when the field is empty', async () => {
    const onSubmit = await submitted(row());

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ cachedAudioInputPerMillionMicroUsd: null }),
    );
  });
});

describe('ModelCostEditForm audio input rate', () => {
  function renderForm(source: ModelCostCatalogRow): { onSubmit: ReturnType<typeof vi.fn> } {
    const onSubmit = vi.fn();
    render(
      <ModelCostEditForm
        row={source}
        isSubmitting={false}
        submitError={null}
        onCancel={vi.fn()}
        onSubmit={onSubmit}
        t={t}
      />,
    );
    return { onSubmit };
  }

  it('is prefilled with the row audio rate and publishes it unchanged', async () => {
    const { onSubmit } = renderForm(row());
    expect(screen.getByLabelText('adminModelCosts.form.audioInputRate')).toHaveValue('0.30');

    await userEvent.click(screen.getByRole('button', { name: 'adminModelCosts.form.publish' }));

    expect(onSubmit).toHaveBeenCalledWith({
      provider: 'GEMINI',
      modelKey: 'gemini-2.5-flash-lite',
      inputPerMillionMicroUsd: 100_000,
      outputPerMillionMicroUsd: 400_000,
      cachedInputPerMillionMicroUsd: 10_000,
      audioInputPerMillionMicroUsd: 300_000,
      cachedAudioInputPerMillionMicroUsd: null,
      costClass: CostClass.CHEAP,
      longContextThresholdTokens: null,
      longContextInputPerMillionMicroUsd: null,
      longContextCachedInputPerMillionMicroUsd: null,
      longContextOutputPerMillionMicroUsd: null,
    });
  });

  it('publishes the edited audio rate as integer micro-USD', async () => {
    const { onSubmit } = renderForm(row());
    const field = screen.getByLabelText('adminModelCosts.form.audioInputRate');
    await userEvent.clear(field);
    await userEvent.type(field, '0.07');
    await userEvent.click(screen.getByRole('button', { name: 'adminModelCosts.form.publish' }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ audioInputPerMillionMicroUsd: 70_000 }),
    );
  });

  it('publishes null (not 0) when the field is emptied', async () => {
    const { onSubmit } = renderForm(row());
    await userEvent.clear(screen.getByLabelText('adminModelCosts.form.audioInputRate'));
    await userEvent.click(screen.getByRole('button', { name: 'adminModelCosts.form.publish' }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ audioInputPerMillionMicroUsd: null }),
    );
  });

  it('blocks Publish and shows an error beside the field for a malformed rate', async () => {
    const { onSubmit } = renderForm(row());
    await userEvent.type(screen.getByLabelText('adminModelCosts.form.audioInputRate'), 'x');

    expect(screen.getByText('adminModelCosts.form.invalidRate')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'adminModelCosts.form.publish' })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
