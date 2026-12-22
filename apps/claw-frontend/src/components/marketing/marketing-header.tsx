'use client';

import { Menu } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { CurrencySwitcher } from '@/components/common/currency-switcher';
import { MarketingAuthActions } from '@/components/marketing/marketing-auth-actions';
import { MarketingLocaleSwitcher } from '@/components/marketing/marketing-locale-switcher';
import { MarketingMobileMenu } from '@/components/marketing/marketing-mobile-menu';
import { MarketingThemeToggle } from '@/components/marketing/marketing-theme-toggle';
import { Button } from '@/components/ui/button';
import { MARKETING_GITHUB_URL, MARKETING_NAV_LINKS, MARKETING_WIDE_NAV_LOCALES } from '@/constants';
import { MarketingAuthActionsVariant } from '@/enums';
import { CopyrightNoticeVariant } from '@/enums/copyright-notice-variant.enum';
import { useMarketingMobileMenu } from '@/hooks/marketing/use-marketing-mobile-menu';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useFeedbackDialogStore } from '@/stores/feedback-dialog.store';

export function MarketingHeader(): React.ReactElement {
  const { t, locale } = useTranslation();
  const wide = MARKETING_WIDE_NAV_LOCALES.includes(locale);
  const { isOpen, setIsOpen, close } = useMarketingMobileMenu();
  const openFeedback = useFeedbackDialogStore((state) => state.openFeedback);

  return (
    <header
      // Same contract as the portal topbar: the toast column measures around
      // whatever is pinned to the top edge.
      data-top-obstacle=""
      className="border-border bg-background/95 supports-[backdrop-filter]:bg-background/75 sticky top-0 z-40 w-full border-b backdrop-blur"
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-6 2xl:px-8">
        <div className="flex shrink-0 flex-col items-start">
          <Link href="/" className="flex shrink-0 items-center gap-2 font-semibold">
            <Image src="/claw-logo.png" alt="" width={32} height={32} aria-hidden="true" priority />
            <span className="text-base">ClawAI</span>
          </Link>
          <CopyrightNotice variant={CopyrightNoticeVariant.COMPACT} />
        </div>

        <nav
          aria-label={t('marketing.header.navLabel')}
          className={cn('hidden items-center gap-4 2xl:gap-6', wide ? '2xl:flex' : 'xl:flex')}
        >
          {MARKETING_NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-muted-foreground hover:text-foreground flex items-center gap-1.5 text-sm font-medium transition-colors"
            >
              {link.icon ? <link.icon className="h-4 w-4" aria-hidden="true" /> : null}
              {t(link.labelKey)}
            </Link>
          ))}
        </nav>

        <div className={cn('hidden shrink-0 items-center gap-1', wide ? '2xl:flex' : 'xl:flex')}>
          <Button variant="ghost" size="sm" asChild>
            <a href={MARKETING_GITHUB_URL} target="_blank" rel="noopener noreferrer">
              {t('marketing.header.github')}
            </a>
          </Button>
          <Button variant="ghost" size="sm" onClick={openFeedback}>
            {t('feedback.launcher.ariaLabel')}
          </Button>
          <CurrencySwitcher />
          <MarketingLocaleSwitcher />
          <MarketingThemeToggle />
          <MarketingAuthActions variant={MarketingAuthActionsVariant.DESKTOP} />
        </div>

        {/* Below 1280px the whole cluster above collapses into the hamburger,
            which put the language control two taps and one discovery away —
            and the only always-visible copy was in the footer, at the bottom of
            a long marketing page. Someone who cannot read the current language
            is exactly the person who cannot find a menu labelled "Menu", so it
            sits in the bar at every width, as it does in the portal. */}
        <div className={cn('flex items-center gap-1', wide ? '2xl:hidden' : 'xl:hidden')}>
          <MarketingLocaleSwitcher />
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            aria-label={t('marketing.header.menuOpen')}
            onClick={() => setIsOpen(true)}
          >
            <Menu className="h-5 w-5" />
          </Button>
        </div>
      </div>

      <MarketingMobileMenu
        navLinks={MARKETING_NAV_LINKS}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        onNavigate={close}
      />
    </header>
  );
}
