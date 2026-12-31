import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PublicLaunchPage } from '@/components/marketing/shared/public-launch-page';
import { PublicLaunchPageSlug } from '@/enums/public-launch-page-slug.enum';
import type { DeepResearchPublicRule } from '@/types/pricing-stage.types';

vi.mock('@/components/adsense/marketing-ad-unit', () => ({
  MarketingAdUnit: ({ slot }: { slot: string | null }) => (
    <aside data-testid="marketing-ad-unit" data-slot={slot ?? ''} />
  ),
}));

vi.mock('@/lib/adsense/adsense-config', () => ({
  getAdSenseSlots: () => ({ content: '2345678901' }),
}));

const catalogResult: { value: unknown } = { value: null };

vi.mock('@/lib/models/public-models-api', () => ({
  fetchPublicModelCatalog: () => Promise.resolve(catalogResult.value),
}));

// The roster is a client component that reads its strings through the locale
// context; this server-component test renders it with no provider around it.
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

const requestLocale: { value: string } = { value: 'en' };
const stageNotice: { value: boolean } = { value: true };
const researchRule: { value: DeepResearchPublicRule | null } = {
  value: null,
};

vi.mock('@/lib/pricing/pricing-stage-api', () => ({
  fetchPricingStage: () =>
    Promise.resolve({ notice: stageNotice.value, deepResearchRule: researchRule.value }),
}));

const planCatalog: { value: unknown } = { value: null };

vi.mock('@/lib/pricing/public-pricing-api', () => ({
  fetchPublicPricingCatalog: () => Promise.resolve(planCatalog.value),
}));

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': requestLocale.value }),
}));

describe('PublicLaunchPage', () => {
  it('renders a structured trust page with one h1, local navigation, and evidence', async () => {
    render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.SECURITY_AND_PRIVACY }));

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: 'On this page' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThanOrEqual(4);
    expect(
      screen.getByRole('complementary', { name: 'Repository-backed note' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/2026-07-27/)).toBeInTheDocument();
  });

  // Replaces a test that asserted a seven-name hardcoded list. That list
  // included DeepSeek, xAI Grok and llama.cpp, which have no connected models
  // here — the page promised three vendors a visitor could not reach.
  it('shows the live roster: each provider the catalog reports, with its real models', async () => {
    const model = (modelKey: string, displayName: string): unknown => ({
      modelKey,
      displayName,
    });
    catalogResult.value = {
      providers: [
        {
          provider: 'OPENAI',
          displayName: 'OpenAI',
          modelCount: 2,
          models: [model('gpt-5', 'GPT 5'), model('gpt-5-mini', 'GPT 5 Mini')],
        },
        {
          provider: 'ANTHROPIC',
          displayName: 'Anthropic',
          modelCount: 1,
          models: [model('claude-x', 'Claude X')],
        },
        { provider: 'DEEPSEEK', displayName: 'DeepSeek', modelCount: 0, models: [] },
      ],
      totalModelCount: 3,
      providerCount: 2,
      generatedAt: '2026-09-12T00:00:00.000Z',
    };

    render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.SUPPORTED_MODELS }));

    expect(screen.getByText('OpenAI')).toBeInTheDocument();
    expect(screen.getByText('Anthropic')).toBeInTheDocument();
    expect(screen.getByText('GPT 5')).toBeInTheDocument();
    expect(screen.getByText('Claude X')).toBeInTheDocument();
    // A provider with no synced model, or one not connected here, must not be named.
    expect(screen.queryByText('DeepSeek')).not.toBeInTheDocument();
    expect(screen.queryByText('xAI Grok')).not.toBeInTheDocument();
    expect(screen.getByText(/exact catalog depends/i)).toBeInTheDocument();
  });

  it('omits the provider section entirely when the catalog is unavailable', async () => {
    catalogResult.value = null;

    render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.SUPPORTED_MODELS }));

    expect(screen.queryByText('OpenAI')).not.toBeInTheDocument();
    // The rest of the page still renders — an outage degrades it, not deletes it.
    expect(screen.getAllByRole('heading', { level: 1 }).length).toBeGreaterThan(0);
  });

  it('wires the configured content AdSense slot into editorial pages', async () => {
    render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.SECURITY_AND_PRIVACY }));

    expect(screen.getByTestId('marketing-ad-unit')).toHaveAttribute('data-slot', '2345678901');
  });

  describe('the privacy page YouTube section', () => {
    afterEach(() => {
      requestLocale.value = 'en';
    });

    it('still renders the privacy page with one h1 and six sections, YouTube last', async () => {
      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.PRIVACY }));

      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(6);
      const headings = screen.getAllByRole('heading', { level: 2 });
      expect(headings.at(-1)).toHaveTextContent('YouTube and Google sign-in');
      expect(screen.getByText(/2026-12-22/)).toBeInTheDocument();
      // The on-this-page navigation reaches the new section.
      expect(
        within(screen.getByRole('navigation', { name: 'On this page' })).getByRole('link', {
          name: 'YouTube and Google sign-in',
        }),
      ).toHaveAttribute('href', '#youtube');
    });

    it('names YouTube API Services and shows the three links as real anchors with rel noopener', async () => {
      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.PRIVACY }));

      const section = screen.getByRole('region', { name: 'YouTube and Google sign-in' });
      expect(within(section).getByText(/ClawAI uses YouTube API Services/)).toBeInTheDocument();
      const expected: readonly (readonly [string, string])[] = [
        ['YouTube Terms of Service', 'https://www.youtube.com/t/terms'],
        ['Google Privacy Policy', 'https://policies.google.com/privacy'],
        [
          'Manage access in your Google account',
          'https://security.google.com/settings/security/permissions',
        ],
      ];
      for (const [name, href] of expected) {
        const link = within(section).getByRole('link', { name });
        expect(link).toHaveAttribute('href', href);
        expect(link).toHaveAttribute('target', '_blank');
        expect(link.getAttribute('rel')).toContain('noopener');
      }
      expect(within(section).getByText(/youtube\.readonly/)).toBeInTheDocument();
      expect(within(section).getByText(/youtube\.upload/)).toBeInTheDocument();
      expect(within(section).getAllByRole('listitem').length).toBeGreaterThanOrEqual(7);
    });

    it('renders the section in Arabic with the same three links', async () => {
      requestLocale.value = 'ar';
      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.PRIVACY }));

      const section = screen.getByRole('region', { name: 'YouTube وتسجيل الدخول عبر Google' });
      expect(within(section).getByText(/YouTube API Services/)).toBeInTheDocument();
      const hrefs = within(section)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href'));
      expect(hrefs).toEqual([
        'https://www.youtube.com/t/terms',
        'https://policies.google.com/privacy',
        'https://security.google.com/settings/security/permissions',
      ]);
    });

    it('adds no link or list to the other launch pages', async () => {
      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.TERMS }));

      expect(screen.queryByRole('link', { name: 'YouTube Terms of Service' })).toBeNull();
      expect(screen.queryByRole('region', { name: 'YouTube and Google sign-in' })).toBeNull();
    });
  });

  describe('the free trial length on the refund page', () => {
    afterEach(() => {
      planCatalog.value = null;
    });

    it('states the length the trial plan has now', async () => {
      planCatalog.value = [{ isTrial: true, trialDurationDays: 45 }];

      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.REFUND_CANCELLATION }));

      expect(screen.getByTestId('free-trial-length')).toHaveTextContent(
        'marketing.pricing.trialLength',
      );
      expect(screen.queryByText(/90-day/)).not.toBeInTheDocument();
    });

    it('says no length when the catalog cannot be read', async () => {
      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.REFUND_CANCELLATION }));

      expect(screen.queryByTestId('free-trial-length')).not.toBeInTheDocument();
      expect(screen.getByText(/needs no payment card/)).toBeInTheDocument();
    });
  });

  describe('the testing and tuning phase notice', () => {
    afterEach(() => {
      stageNotice.value = true;
    });

    it.each([PublicLaunchPageSlug.TERMS, PublicLaunchPageSlug.REFUND_CANCELLATION])(
      'is on the %s page',
      async (slug) => {
        render(await PublicLaunchPage({ slug }));

        expect(screen.getByTestId('pricing-stage-notice')).toBeInTheDocument();
      },
    );

    it.each([PublicLaunchPageSlug.PRIVACY, PublicLaunchPageSlug.ABOUT])(
      'is not on the %s page, which speaks of no price',
      async (slug) => {
        render(await PublicLaunchPage({ slug }));

        expect(screen.queryByTestId('pricing-stage-notice')).not.toBeInTheDocument();
      },
    );

    it('leaves the terms and their promises in place when an administrator hides it', async () => {
      stageNotice.value = false;

      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.REFUND_CANCELLATION }));

      expect(screen.queryByTestId('pricing-stage-notice')).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: 'Cancel any time from your account' }),
      ).toBeInTheDocument();
    });
  });

  describe('company details and commerce policies', () => {
    afterEach(() => {
      requestLocale.value = 'en';
    });

    it('shows the company address and email on the About page', async () => {
      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.ABOUT }));

      expect(screen.getByRole('region', { name: 'Company details' })).toBeInTheDocument();
      expect(screen.getByText('Cairo, Egypt')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'admin@claw-ai.co' })).toHaveAttribute(
        'href',
        'mailto:admin@claw-ai.co',
      );
      expect(screen.queryByText('Phone')).not.toBeInTheDocument();
    });

    it('renders the refund policy with its own effective date and one h1', async () => {
      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.REFUND_CANCELLATION }));

      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByText(/Effective date/)).toBeInTheDocument();
      expect(screen.getByText('2026-12-31')).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: 'Cancel any time from your account' }),
      ).toBeInTheDocument();
    });

    it('renders the delivery policy in Arabic, chrome included', async () => {
      requestLocale.value = 'ar';
      render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.DELIVERY_SHIPPING }));

      expect(screen.getByRole('navigation', { name: 'في هذه الصفحة' })).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: 'ClawAI خدمة رقمية' }),
      ).toBeInTheDocument();
      expect(screen.getByText(/تاريخ السريان/)).toBeInTheDocument();
      expect(screen.getByText('Cairo, Egypt')).toBeInTheDocument();
    });
  });

  it.each([PublicLaunchPageSlug.TERMS, PublicLaunchPageSlug.REFUND_CANCELLATION])(
    'states the Deep research cancel rule on %s once it is in force',
    async (slug) => {
      researchRule.value = { goodResultBps: 3_000, fullPriceBps: 5_000, deliveredBps: 3_000 };

      render(await PublicLaunchPage({ slug }));

      expect(screen.getByTestId('deep-research-price-rules')).toHaveTextContent(
        'billing.deepResearchRule.cancelUpToFullPrice',
      );
      researchRule.value = null;
    },
  );
});

describe('PublicLaunchPage closing call to action', () => {
  it('lets the buttons wrap under the sentence instead of squeezing it', async () => {
    render(await PublicLaunchPage({ slug: PublicLaunchPageSlug.SECURITY_AND_PRIVACY }));
    const link = screen.getByRole('link', { name: /contact/i });
    const panel = link.closest('section') as HTMLElement;
    expect(panel).toHaveClass('flex', 'flex-wrap');
    expect(panel.querySelector('p')).toHaveClass('basis-80', 'flex-1');
  });
});
