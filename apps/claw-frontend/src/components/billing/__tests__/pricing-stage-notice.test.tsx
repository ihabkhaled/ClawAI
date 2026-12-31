import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PortalPricingStageNotice } from '@/components/billing/portal-pricing-stage-notice';
import { PricingStageNotice } from '@/components/billing/pricing-stage-notice';
import { PRICING_STAGE_TRANSLATIONS } from '@/lib/i18n/locales/pricing-stage-translations';
import { creditRepository } from '@/repositories/credit/credit.repository';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'ar' }),
}));
vi.mock('@/repositories/credit/credit.repository', () => ({
  creditRepository: { getPricingStage: vi.fn() },
}));

const inQueryClient = (element: ReactElement): ReactElement => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {element}
  </QueryClientProvider>
);

describe('PricingStageNotice', () => {
  beforeEach(() => vi.resetAllMocks());

  it('says it all and leads to the contact page in the reader language', () => {
    render(<PricingStageNotice />);

    for (const key of ['title', 'body', 'notFreeTrial', 'commitments']) {
      expect(screen.getByText(`billing.pricingStage.${key}`)).toBeInTheDocument();
    }
    expect(screen.getByRole('link')).toHaveAttribute('href', '/ar/contact');
  });

  it('shows on a signed-in screen while the setting is on', async () => {
    vi.mocked(creditRepository.getPricingStage).mockResolvedValue({
      notice: true,
      deepResearchRule: null,
    });

    render(inQueryClient(<PortalPricingStageNotice />));

    expect(await screen.findByTestId('pricing-stage-notice')).toBeInTheDocument();
  });

  it('shows nothing once the setting is off', async () => {
    vi.mocked(creditRepository.getPricingStage).mockResolvedValue({
      notice: false,
      deepResearchRule: null,
    });

    const { container } = render(inQueryClient(<PortalPricingStageNotice />));

    await vi.waitFor(() => expect(creditRepository.getPricingStage).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows when the setting cannot be read', async () => {
    vi.mocked(creditRepository.getPricingStage).mockRejectedValue(new Error('down'));

    render(inQueryClient(<PortalPricingStageNotice />));

    expect(await screen.findByTestId('pricing-stage-notice')).toBeInTheDocument();
  });

  it('has every sentence in all 13 languages, none left in English', () => {
    const { en, ...others } = PRICING_STAGE_TRANSLATIONS;

    expect(Object.keys(others)).toHaveLength(12);
    for (const words of Object.values(others)) {
      expect(Object.keys(words)).toEqual(Object.keys(en));
      for (const [key, text] of Object.entries(words)) {
        expect(text.trim()).not.toBe('');
        expect(text).not.toBe(en[key as keyof typeof en]);
      }
    }
  });
});
