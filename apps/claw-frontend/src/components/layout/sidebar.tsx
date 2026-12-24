'use client';

import { X, Zap } from 'lucide-react';
import Link from 'next/link';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { APP_VERSION, ROUTES } from '@/constants';
import { useDrawerLink } from '@/hooks/layout/use-drawer-link';
import { useSidebarController } from '@/hooks/layout/use-sidebar-controller';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';

import { GpuBadge } from './gpu-badge';
import { SidebarFeedbackItem } from './sidebar-feedback-item';
import { SidebarNavItem } from './sidebar-nav-item';

export function Sidebar() {
  const { isOpen, close, handleOverlayClick, items } = useSidebarController();
  const { t } = useTranslation();
  const homeLink = useDrawerLink(ROUTES.CHAT);

  return (
    <>
      {isOpen ? (
        <div
          className="nav-rail:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
          onClick={handleOverlayClick}
          role="presentation"
          aria-hidden
        />
      ) : null}

      <aside
        data-mobile-sidebar
        role={isOpen ? 'dialog' : undefined}
        aria-modal={isOpen ? true : undefined}
        aria-label={isOpen ? t('accessibility.navigation') : undefined}
        className={cn(
          // Drawer first, rail as the override. The closed state below is now
          // UNPREFIXED, so the bottom sheet is genuinely hidden at every width
          // that is not `nav-rail:` — it used to be gated on `touch:`, which a
          // tablet also matches, so the sheet hid itself at 1032px where the
          // hamburger that reopens it was already gone. See the `nav-rail`
          // declaration in globals.css for the measurement.
          'bg-card duration-normal ease-expo-out fixed z-50 flex flex-col transition-transform',
          'shadow-floating inset-x-0 top-auto bottom-0 h-[85dvh] rounded-t-2xl border-t',
          'nav-rail:visible nav-rail:pointer-events-auto nav-rail:static nav-rail:inset-auto nav-rail:h-full nav-rail:w-[var(--sidebar-width)] nav-rail:translate-y-0 nav-rail:rounded-none nav-rail:border-e nav-rail:border-t-0 nav-rail:shadow-none',
          isOpen ? 'visible translate-y-0' : 'pointer-events-none invisible translate-y-full',
        )}
      >
        <div className="flex h-16 items-center justify-between gap-2 px-4 sm:px-6">
          <Link
            href={ROUTES.CHAT}
            {...homeLink}
            className="group focus-visible:ring-primary/40 flex min-h-11 items-center gap-3 rounded-lg transition-colors outline-none focus-visible:ring-2"
          >
            <div className="bg-primary/10 ring-primary/20 duration-normal ease-expo-out group-hover:bg-primary/15 group-hover:ring-primary/30 flex h-9 w-9 items-center justify-center rounded-xl ring-1 transition-all">
              <Zap className="text-primary h-4 w-4" />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-sm font-bold tracking-tight">{t('common.brandName')}</span>
              <span className="text-muted-foreground touch:text-xs text-[10px] font-medium tracking-wider uppercase">
                {t('common.brandTagline')}
              </span>
            </div>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            className="nav-rail:hidden"
            onClick={close}
            aria-label={t('accessibility.closeSidebar')}
          >
            <X className="h-5 w-5" />
          </Button>
        </div>
        <CopyrightNotice className="-mt-1 px-4 pb-2 sm:px-6" />
        <Separator />
        <nav className="scroll-fade-y flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {items.map((item) => (
            <SidebarNavItem key={item.href} item={item} />
          ))}
          <SidebarFeedbackItem />
        </nav>
        <Separator />
        <div className="safe-bottom safe-bottom-base-nav flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
          <span className="bg-muted/60 text-muted-foreground touch:text-xs rounded-full px-2 py-0.5 text-[11px] font-medium">
            {t('common.brandVersion', { version: APP_VERSION })}
          </span>
          <GpuBadge />
        </div>
      </aside>
    </>
  );
}
