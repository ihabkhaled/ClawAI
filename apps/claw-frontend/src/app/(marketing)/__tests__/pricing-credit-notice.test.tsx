import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import PricingPage from '@/app/(marketing)/pricing/page';
import { fetchCreditNotice } from '@/lib/pricing/credit-notice-api';

vi.mock('next/headers', () => ({ headers: vi.fn().mockResolvedValue(new Headers()) }));
vi.mock('@/lib/pricing/credit-notice-api', () => ({ fetchCreditNotice: vi.fn() }));
vi.mock('@/lib/pricing/public-pricing-api', () => ({
  fetchPublicPricingCatalog: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/highlights/public-highlight-plans-api', () => ({
  fetchPublicHighlightPlanLimits: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/components/marketing/home/pricing-section', () => ({ PricingSection: () => null }));
vi.mock('@/components/marketing/highlight-studio/highlight-studio-teaser', () => ({
  HighlightStudioTeaser: () => null,
}));
vi.mock('@/components/marketing/video-in-chat/video-in-chat-teaser', () => ({
  VideoInChatTeaser: () => null,
}));
vi.mock('@/components/marketing/deep-research/deep-research-teaser', () => ({
  DeepResearchTeaser: () => null,
}));
vi.mock('@/components/marketing/features/feature-page-teaser', () => ({
  FeaturePageTeaser: () => null,
}));
vi.mock('@/components/marketing/shared/marketing-request-scene-gallery', () => ({
  MarketingRequestSceneGallery: () => null,
}));
vi.mock('@/components/marketing/shared/marketing-video-section', () => ({
  MarketingVideoSection: () => null,
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

describe('PricingPage credit notice', () => {
  it('tells visitors what will need credit', async () => {
    vi.mocked(fetchCreditNotice).mockResolvedValue({ charging: false, startDate: 0 });
    render(await PricingPage());
    expect(screen.getByText('billing.creditNotice.soon')).toBeInTheDocument();
  });

  it('shows no notice when auth cannot say', async () => {
    vi.mocked(fetchCreditNotice).mockResolvedValue(null);
    render(await PricingPage());
    expect(screen.queryByTestId('free-credit-notice')).not.toBeInTheDocument();
  });
});
