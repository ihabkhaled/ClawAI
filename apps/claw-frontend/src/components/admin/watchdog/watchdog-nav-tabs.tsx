import Link from 'next/link';
import type { ReactElement } from 'react';

import { cn } from '@/lib/utils';
import type { WatchdogNavTabsProps } from '@/types/watchdog-explorer.types';

/** Link tabs of the watchdog routes: one row that scrolls on a phone and follows the writing direction. */
export function WatchdogNavTabs({ tabs, label }: WatchdogNavTabsProps): ReactElement {
  return (
    <nav aria-label={label} className="border-border overflow-x-auto border-b">
      <ul className="flex w-max min-w-full gap-1">
        {tabs.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={tab.isCurrent ? 'page' : undefined}
              className={cn(
                'touch:min-h-11 focus-visible:ring-ring inline-flex items-center border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:outline-none focus-visible:ring-inset',
                tab.isCurrent
                  ? 'border-primary text-primary'
                  : 'text-muted-foreground hover:text-foreground border-transparent',
              )}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
