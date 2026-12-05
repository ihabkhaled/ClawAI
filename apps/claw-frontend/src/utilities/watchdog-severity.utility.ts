import { WatchdogSeverity } from '@/enums/watchdog-severity.enum';

/** Badge variant per severity — `components/ui/badge.tsx`'s own status variants, not a bespoke colour. */
const WATCHDOG_SEVERITY_BADGE_VARIANT: Record<
  WatchdogSeverity,
  'info' | 'warning' | 'destructive'
> = {
  [WatchdogSeverity.LOW]: 'info',
  [WatchdogSeverity.MEDIUM]: 'warning',
  [WatchdogSeverity.HIGH]: 'warning',
  [WatchdogSeverity.CRITICAL]: 'destructive',
};

export function getWatchdogSeverityBadgeVariant(
  severity: WatchdogSeverity,
): 'info' | 'warning' | 'destructive' {
  return WATCHDOG_SEVERITY_BADGE_VARIANT[severity];
}
