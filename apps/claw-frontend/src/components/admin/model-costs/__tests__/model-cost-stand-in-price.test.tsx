import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ModelCostEditForm } from '@/components/admin/model-costs/model-cost-edit-form';
import { ModelPricingSource } from '@/enums/model-pricing-source.enum';
import type { ModelCostCatalogRow } from '@/types/model-cost.types';

// A PROVIDER_FALLBACK row carries ANOTHER model's rates (the provider's dearest
// one), used by billing as a stand-in. Pre-filling them as editable values meant
// one click on Publish saved another model's price as this model's own.

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}:${JSON.stringify(params)}`;

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t, locale: 'en', dir: 'ltr' }),
}));

const RATE_LABELS = [
  'adminModelCosts.form.inputRate',
  'adminModelCosts.form.outputRate',
  'adminModelCosts.form.cachedInputRate',
  'adminModelCosts.form.audioInputRate',
  'adminModelCosts.form.cachedAudioInputRate',
];

const standIn = (overrides: Partial<ModelCostCatalogRow> = {}): ModelCostCatalogRow => ({
  provider: 'ANTHROPIC',
  modelKey: 'claude-nobody-priced',
  displayName: null,
  pricingSource: ModelPricingSource.PROVIDER_FALLBACK,
  inputPerMillionMicroUsd: 15_000_000,
  outputPerMillionMicroUsd: 75_000_000,
  cachedInputPerMillionMicroUsd: 1_500_000,
  audioInputPerMillionMicroUsd: 18_000_000,
  cachedAudioInputPerMillionMicroUsd: 2_000_000,
  costClass: 'ULTRA',
  isAdminOverride: false,
  version: 4,
  lastVerifiedAt: null,
  ...overrides,
});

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

const publishButton = (): HTMLElement =>
  screen.getByRole('button', { name: 'adminModelCosts.form.publish' });

describe('editing a model that only has a stand-in price', () => {
  it('leaves every rate field empty', () => {
    renderForm(standIn());

    for (const label of RATE_LABELS) {
      expect(screen.getByLabelText(label), label).toHaveValue('');
    }
  });

  it('says there is no own price and names the stand-in rates as read-only text', () => {
    renderForm(standIn());

    expect(screen.getByRole('note')).toHaveTextContent('adminModelCosts.form.noOwnPrice');
    expect(screen.getByRole('note')).toHaveTextContent(
      // Each amount is isolated left-to-right so Arabic and Persian do not reorder it.
      `adminModelCosts.form.standInRates:${JSON.stringify({
        input: '\u2066$15.00\u2069',
        output: '\u2066$75.00\u2069',
      })}`,
    );
  });

  it('shows the notice without any figure for a row opened from "Needs a price"', () => {
    renderForm(standIn({ inputPerMillionMicroUsd: null, outputPerMillionMicroUsd: null }));

    expect(screen.getByRole('note')).toHaveTextContent('adminModelCosts.form.noOwnPrice');
    expect(screen.getByRole('note')).not.toHaveTextContent('adminModelCosts.form.standInRates');
  });

  it('cannot publish the stand-in rates, or an empty price, by pressing Publish', async () => {
    const { onSubmit } = renderForm(standIn());

    expect(publishButton()).toBeDisabled();
    await userEvent.click(publishButton());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('publishes only what the operator typed, with nothing borrowed', async () => {
    const { onSubmit } = renderForm(standIn());

    await userEvent.type(screen.getByLabelText('adminModelCosts.form.inputRate'), '3');
    await userEvent.type(screen.getByLabelText('adminModelCosts.form.outputRate'), '15');
    await userEvent.click(publishButton());

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        inputPerMillionMicroUsd: 3_000_000,
        outputPerMillionMicroUsd: 15_000_000,
        cachedInputPerMillionMicroUsd: null,
        audioInputPerMillionMicroUsd: null,
      }),
    );
  });

  it('lets a free model be published only when 0 is typed', async () => {
    const { onSubmit } = renderForm(standIn());

    await userEvent.type(screen.getByLabelText('adminModelCosts.form.inputRate'), '0');
    await userEvent.type(screen.getByLabelText('adminModelCosts.form.outputRate'), '0');
    await userEvent.click(publishButton());

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ inputPerMillionMicroUsd: 0, outputPerMillionMicroUsd: 0 }),
    );
  });

  it('keeps Publish blocked for an unpriced model until both rates are typed', () => {
    renderForm(
      standIn({
        pricingSource: ModelPricingSource.UNPRICED,
        inputPerMillionMicroUsd: null,
        outputPerMillionMicroUsd: null,
        cachedInputPerMillionMicroUsd: null,
        audioInputPerMillionMicroUsd: null,
        version: 0,
      }),
    );

    expect(publishButton()).toBeDisabled();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it.each([ModelPricingSource.PUBLISHED, ModelPricingSource.DATED_FAMILY])(
    'still pre-fills a %s row, which is the model own price',
    (pricingSource) => {
      renderForm(standIn({ pricingSource }));

      expect(screen.getByLabelText('adminModelCosts.form.inputRate')).toHaveValue('15.00');
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
      expect(publishButton()).toBeEnabled();
    },
  );
});
