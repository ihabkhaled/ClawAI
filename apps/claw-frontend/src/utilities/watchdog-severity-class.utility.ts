import type { VariantProps } from 'class-variance-authority';

import type { badgeVariants } from '@/components/ui/badge';
import { WATCHDOG_SEVERITY_LABEL_KEYS } from '@/constants/watchdog-explorer.constants';
import { WatchdogExplorerSeverity } from '@/enums/watchdog-explorer-severity.enum';

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

const SEVERITY_VARIANTS: Readonly<Record<WatchdogExplorerSeverity, BadgeVariant>> = {
  [WatchdogExplorerSeverity.LOW]: 'info',
  [WatchdogExplorerSeverity.MEDIUM]: 'warning',
  [WatchdogExplorerSeverity.HIGH]: 'destructive',
  [WatchdogExplorerSeverity.CRITICAL]: 'destructive',
};

/** The severity class behind a wire word, or null for a word this page does not know (never guessed). */
export function toWatchdogExplorerSeverity(
  raw: string | null | undefined,
): WatchdogExplorerSeverity | null {
  const word = (raw ?? '').trim().toLowerCase();
  return Object.values(WatchdogExplorerSeverity).find((value) => value === word) ?? null;
}

/**
 * Colour is never the only signal: the class word is always printed, and `critical` additionally gets a
 * ring and upper case so it differs from `high` for anyone who cannot tell the reds apart.
 */
export function getWatchdogSeverityPill(raw: string | null | undefined): {
  labelKey: string | null;
  variant: BadgeVariant;
  className: string;
} {
  const severity = toWatchdogExplorerSeverity(raw);
  if (severity === null) {
    return { labelKey: null, variant: 'secondary', className: '' };
  }
  return {
    labelKey: WATCHDOG_SEVERITY_LABEL_KEYS[severity],
    variant: SEVERITY_VARIANTS[severity],
    className:
      severity === WatchdogExplorerSeverity.CRITICAL
        ? 'ring-destructive font-bold uppercase ring-2'
        : '',
  };
}
