import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MarketingFooter } from '@/components/marketing/marketing-footer';
import { Locale } from '@/enums/locale.enum';
import { getPublishedPages } from '@/utilities/content-registry.utility';
import { buildMarketingFooterData } from '@/utilities/marketing-footer-data.utility';

// Mock factories are hoisted above imports, so they must not reference
// imported bindings (e.g. the Locale enum) — use the equivalent literal
// string values instead.
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
  SUPPORTED_LOCALES: [{ locale: 'en', label: 'English', dir: 'ltr' }],
}));

vi.mock('@/hooks/use-locale', () => ({
  useLocale: () => ({ locale: 'en', dir: 'ltr', setLocale: vi.fn() }),
}));

vi.mock('@/hooks/use-locale-navigation', () => ({
  useLocaleNavigation: () => ({ replaceLocale: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('next/image', () => ({
  default: (props: React.ComponentProps<'img'>) => <img {...props} alt={props.alt ?? ''} />,
}));

describe('MarketingFooter', () => {
  // globals.css hides [data-no-print] on paper; the copyright notice must not be inside it (ADR-316).
  it('keeps the copyright notice when the page is printed, and hides the links', () => {
    const { container } = render(<MarketingFooter {...buildMarketingFooterData(Locale.EN)} />);

    expect(
      container.querySelector('[data-copyright-notice]')?.closest('[data-no-print]'),
    ).toBeNull();
    expect(screen.getByText('marketing.footer.github').closest('[data-no-print]')).not.toBeNull();
  });

  it('renders GitHub and documentation links pointing at the real repository', () => {
    render(<MarketingFooter {...buildMarketingFooterData(Locale.EN)} />);
    expect(screen.getByText('marketing.footer.github')).toHaveAttribute(
      'href',
      'https://github.com/ihabkhaled/ClawAI',
    );
    expect(screen.getByText('marketing.footer.documentation')).toHaveAttribute(
      'href',
      'https://github.com/ihabkhaled/ClawAI/tree/main/docs',
    );
  });

  it('only links to PUBLISHED registry pages, never a PLANNED slug', () => {
    render(<MarketingFooter {...buildMarketingFooterData(Locale.EN)} />);
    const publishedPaths = new Set(getPublishedPages().map((page) => page.canonicalPath));
    // Auth/app entry points and same-page anchors (/#pricing) are not registry
    // content, so they are exempt. The guarantee under test is narrower and
    // still intact: any link that looks like a marketing route must resolve to
    // a PUBLISHED entry, never a PLANNED one.
    const nonRegistryLinks = new Set(['/', '/en/login', '/en/register', '/chat']);
    for (const link of screen.getAllByRole('link')) {
      const href = link.getAttribute('href') ?? '';
      const isKnownStaticLink =
        href.startsWith('http') ||
        href.startsWith('mailto:') ||
        href.startsWith('/#') ||
        nonRegistryLinks.has(href);
      if (!isKnownStaticLink) {
        expect(publishedPaths.has(href)).toBe(true);
      }
    }
  });

  it('hides social links when none are configured', () => {
    render(<MarketingFooter {...buildMarketingFooterData(Locale.EN)} />);
    expect(screen.queryByText('marketing.footer.socialX')).not.toBeInTheDocument();
  });

  it('renders each public destination once for the active locale', () => {
    render(<MarketingFooter {...buildMarketingFooterData(Locale.EN)} />);
    const internalHrefs = screen
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
      .filter((href): href is string => href !== null && href.startsWith('/'));

    expect(internalHrefs.filter((href) => href === '/features')).toHaveLength(1);
    expect(new Set(internalHrefs).size).toBe(internalHrefs.length);
  });

  it('links cluster hubs without flattening every child into Explore', () => {
    render(<MarketingFooter {...buildMarketingFooterData(Locale.EN)} />);
    const hrefs = screen.getAllByRole('link').map((link) => link.getAttribute('href'));

    expect(hrefs).toContain('/learn');
    expect(hrefs).toContain('/integrations');
    expect(hrefs).not.toContain('/learn/what-is-rag');
    expect(hrefs).not.toContain('/integrations/github');
  });

  // The owner's list: every policy a customer or a payment provider looks for,
  // reachable from every public page, in every locale.
  it.each(Object.values(Locale))(
    'lists Company & legal links with the address and email in %s',
    (locale) => {
      render(<MarketingFooter {...buildMarketingFooterData(locale)} />);

      expect(screen.getByText('marketing.footer.companyHeading')).toBeInTheDocument();
      const expected: Array<[string, string]> = [
        ['marketing.footer.linkAbout', '/about'],
        ['marketing.footer.linkContact', '/contact'],
        ['marketing.footer.linkPrivacy', '/privacy'],
        ['marketing.footer.linkTerms', '/terms'],
        ['marketing.footer.linkDeliveryShipping', '/delivery-shipping'],
        ['marketing.footer.linkRefundCancellation', '/refund-cancellation'],
        ['marketing.footer.linkCookies', '/cookies'],
        ['marketing.footer.linkAcceptableUse', '/acceptable-use'],
      ];
      for (const [label, href] of expected) {
        expect(screen.getByText(label).closest('a')).toHaveAttribute('href', href);
      }
      expect(screen.getByText('Cairo, Egypt')).toBeInTheDocument();
      expect(screen.getByText('admin@claw-ai.co').closest('a')).toHaveAttribute(
        'href',
        'mailto:admin@claw-ai.co',
      );
    },
  );
});
