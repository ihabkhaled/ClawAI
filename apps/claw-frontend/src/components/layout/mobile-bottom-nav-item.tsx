'use client';

import { Lock } from 'lucide-react';
import Link from 'next/link';

import { useDrawerLink } from '@/hooks/layout/use-drawer-link';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { MobileBottomNavLinkProps } from '@/types/mobile-bottom-nav.types';

export function MobileBottomNavItem({
  item,
  isActive,
}: MobileBottomNavLinkProps): React.ReactElement {
  const { t } = useTranslation();
  const drawerLink = useDrawerLink(item.href);
  const itemClass = cn(
    'touch:text-xs relative flex h-full min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 text-center text-[10px] leading-tight font-medium transition-colors sm:text-xs',
    // Inset: the scrolling list would clip a ring drawn outside the tab.
    'focus-visible:ring-primary/40 focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
    isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
  );
  const content = (
    <>
      {isActive ? (
        <span
          aria-hidden
          className="bg-primary absolute top-0 left-1/2 h-1 w-6 -translate-x-1/2 rounded-full shadow-[0_0_8px_hsl(var(--primary)/0.5)]"
        />
      ) : null}
      <item.icon
        className={cn(
          'h-5 w-5 shrink-0 transition-transform duration-150 motion-reduce:transition-none',
          isActive ? 'scale-110 motion-reduce:scale-100' : 'scale-100',
        )}
      />
      <span className="line-clamp-2 max-w-full break-words break-keep whitespace-normal">
        {t(item.labelKey)}
      </span>
    </>
  );

  if (item.disabled === true) {
    return (
      <span aria-disabled="true" className={cn(itemClass, 'cursor-not-allowed opacity-50')}>
        {content}
      </span>
    );
  }

  return (
    <Link
      href={item.href}
      {...drawerLink}
      aria-current={isActive ? 'page' : undefined}
      className={itemClass}
    >
      {content}
      {item.isLocked === true ? (
        <>
          <Lock className="absolute end-2 top-2 h-3 w-3" aria-hidden="true" />
          <span className="sr-only">{t('featureAccess.locked.navHint')}</span>
        </>
      ) : null}
    </Link>
  );
}
