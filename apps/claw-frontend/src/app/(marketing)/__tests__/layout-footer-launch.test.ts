import { beforeEach, describe, expect, it, vi } from 'vitest';

import MarketingLayout from '../layout';

const buildMarketingFooterData = vi.hoisted(() => vi.fn());
const isDeepResearchPubliclyLaunched = vi.hoisted(() => vi.fn());

vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-claw-locale': 'en' }) }));
vi.mock('@/lib/deep-research/deep-research-launch', () => ({ isDeepResearchPubliclyLaunched }));
vi.mock('@/lib/display-currency/fetch-display-currency-context', () => ({
  fetchDisplayCurrencyContext: async () => null,
}));
vi.mock('@/utilities/marketing-footer-data.utility', () => ({ buildMarketingFooterData }));
vi.mock('@/components/adsense/adsense-head', () => ({ AdSenseHead: () => null }));
vi.mock('@/components/layout/skip-to-content', () => ({ SkipToContent: () => null }));
vi.mock('@/components/marketing/marketing-feedback-reporter', () => ({
  MarketingFeedbackReporter: () => null,
}));
vi.mock('@/components/marketing/marketing-footer', () => ({ MarketingFooter: () => null }));
vi.mock('@/components/marketing/marketing-header', () => ({ MarketingHeader: () => null }));

describe('marketing layout: the footer follows the live Deep research key', () => {
  beforeEach(() => {
    buildMarketingFooterData.mockReset().mockReturnValue({});
  });

  it.each([true, false])('passes the live launch state %s to the footer data', async (launched) => {
    isDeepResearchPubliclyLaunched.mockResolvedValue(launched);
    await MarketingLayout({ children: null });
    expect(buildMarketingFooterData).toHaveBeenCalledWith('en', launched);
  });
});
