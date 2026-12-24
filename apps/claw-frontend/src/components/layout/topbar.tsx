'use client';

import { Menu } from 'lucide-react';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { CurrencySwitcher } from '@/components/common/currency-switcher';
import { NotificationBell } from '@/components/notifications/notification-bell';
import { TourLauncher } from '@/components/tour/tour-launcher';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { APP_VERSION } from '@/constants';
import { CopyrightNoticeVariant } from '@/enums/copyright-notice-variant.enum';
import { useTopbarTitle } from '@/hooks/layout/use-topbar-title';
import { useTranslation } from '@/lib/i18n';
import { useSidebarStore } from '@/stores/sidebar.store';

import { Breadcrumb } from './breadcrumb';
import { GlobalSearch } from './global-search';
import { LocaleSwitcher } from './locale-switcher';
import { ThemeSwitcher } from './theme-switcher';
import { TopbarFeedbackButton } from './topbar-feedback-button';
import { TopbarOverflowMenu } from './topbar-overflow-menu';
import { UserMenu } from './user-menu';

export function Topbar() {
  const { toggle } = useSidebarStore();
  const { t } = useTranslation();
  const title = useTopbarTitle();

  return (
    <header
      // The toast column stacks from the top edge and measures around whatever
      // is pinned there; without this it would cover the search box and the
      // account menu.
      data-top-obstacle=""
      // `@container`: the controls in here have to answer to the WIDTH OF THIS
      // BAR, not the width of the window. Once the sidenav is a 256px rail the
      // two numbers are 256px apart, and every `sm:`-gated label in here was
      // sizing itself against the wrong one — at 793x773 the right-hand cluster
      // came to 564px inside a 537px bar, so the account menu was clipped by
      // the viewport edge and the page title was squeezed to 0px. See the
      // username label in user-menu.tsx for the one `@`-gated element.
      // The gap and the side padding are `@`-gated for the same reason as the
      // labels: at 768x1024 the bar is 512px and `sm:px-6` was spending 48px of
      // it on air, which is where the last 3px of overflow came from.
      className="border-border/30 bg-card/85 @container sticky top-0 z-30 flex h-16 w-full min-w-0 items-center justify-between gap-1 border-b px-2 backdrop-blur-md backdrop-saturate-150 supports-[backdrop-filter]:bg-[hsl(var(--surface-glass))] @2xl:gap-2 @2xl:px-6"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
        <Button
          variant="ghost"
          size="icon"
          // `nav-rail:hidden`, not `md:hidden`: this button is the ONLY way to
          // reopen the sidebar in drawer mode, so it has to disappear on
          // exactly the condition that makes the sidebar permanent — never one
          // pixel earlier. Under `md:hidden` a tablet lost it at 768px while
          // the sidebar stayed a hidden sheet, leaving no navigation at all.
          className="nav-rail:hidden shrink-0"
          onClick={toggle}
          aria-label={t('accessibility.toggleSidebar')}
        >
          <Menu className="h-5 w-5" />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col items-start justify-center">
          <div className="flex w-full min-w-0 items-center gap-2 sm:gap-4">
            {/* By bar width, not window width: beside the sidebar a 768px tablet has a 512px bar,
                and the crumbs cut the page title off. The sidebar still leads to the parent. */}
            <div className="hidden min-w-0 @2xl:block" data-testid="topbar-breadcrumb">
              <Breadcrumb />
            </div>
            {title ? (
              <h1
                key={title}
                className="ease-expo-out animate-in fade-in slide-in-from-left-2 truncate-fixed min-w-0 text-sm font-semibold tracking-tight duration-300 sm:text-lg"
              >
                {title}
              </h1>
            ) : null}
          </div>
          {/* Shown at every width. On a narrow bar the version wraps under the notice, uncut. */}
          <div className="flex w-full min-w-0 flex-wrap items-center gap-x-2">
            <CopyrightNotice variant={CopyrightNoticeVariant.COMPACT} />
            <bdi
              dir="ltr"
              title={t('common.brandVersion', { version: APP_VERSION })}
              data-testid="topbar-version"
              className="text-muted-foreground touch:text-xs text-[10px] leading-4 whitespace-nowrap max-[359px]:!text-[10px]"
            >
              {`v${APP_VERSION}`}
            </bdi>
          </div>
        </div>
      </div>
      <div className="flex min-w-0 shrink-0 items-center gap-0.5 sm:gap-2">
        <GlobalSearch />
        <NotificationBell />
        {/* Wide bar: every secondary control sits inline. Narrow bar (a phone in either
            orientation, or a tablet beside the sidebar rail): the same controls are gathered in one
            panel behind the "More" button, so nothing is lost, the account menu is never pushed off
            the edge and the page title keeps its width. Inline needs 60rem of the bar's content box:
            from `@3xl` an 844px landscape phone put all of them inline and left the title 0 to 16px.
            Not `@5xl` (64rem): a 1280px laptop has 61rem there and the room to show them. */}
        <div
          className="hidden items-center gap-1 @min-[60rem]:flex @min-[60rem]:gap-2"
          data-testid="topbar-inline-controls"
        >
          <Separator orientation="vertical" className="h-6" />
          <CurrencySwitcher />
          <LocaleSwitcher />
          <TourLauncher />
          <TopbarFeedbackButton />
          <ThemeSwitcher />
          <Separator orientation="vertical" className="h-6" />
        </div>
        <TopbarOverflowMenu />
        <UserMenu />
      </div>
    </header>
  );
}
