import { WatchdogActionOutcome } from '@/enums/watchdog-action-outcome.enum';

const WATCHDOG_ACTION_OUTCOME_BADGE_VARIANT: Record<
  WatchdogActionOutcome,
  'secondary' | 'success' | 'destructive'
> = {
  [WatchdogActionOutcome.SIMULATED]: 'secondary',
  [WatchdogActionOutcome.SUCCEEDED]: 'success',
  [WatchdogActionOutcome.FAILED]: 'destructive',
};

export function getWatchdogActionOutcomeBadgeVariant(
  outcome: WatchdogActionOutcome,
): 'secondary' | 'success' | 'destructive' {
  return WATCHDOG_ACTION_OUTCOME_BADGE_VARIANT[outcome];
}
