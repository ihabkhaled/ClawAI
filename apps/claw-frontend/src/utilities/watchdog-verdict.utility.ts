import type { VariantProps } from 'class-variance-authority';

import type { badgeVariants } from '@/components/ui/badge';
import { WATCHDOG_VERDICT_LABEL_KEYS } from '@/constants/watchdog-explorer.constants';
import { WatchdogVerdict } from '@/enums/watchdog-verdict.enum';

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

const VERDICT_VARIANTS: Readonly<Record<WatchdogVerdict, BadgeVariant>> = {
  [WatchdogVerdict.INCIDENT]: 'destructive',
  [WatchdogVerdict.ATTACK]: 'warning',
  [WatchdogVerdict.POSTURE]: 'info',
  [WatchdogVerdict.OPERATIONAL]: 'secondary',
  [WatchdogVerdict.ACTIVITY]: 'outline',
};

/** The pill of a verdict word; an unknown word is printed as it came, never guessed at. */
export function getWatchdogVerdictPill(raw: string): {
  labelKey: string | null;
  variant: BadgeVariant;
} {
  const verdict = Object.values(WatchdogVerdict).find((value) => value === raw.toLowerCase());
  return verdict === undefined
    ? { labelKey: null, variant: 'secondary' }
    : { labelKey: WATCHDOG_VERDICT_LABEL_KEYS[verdict], variant: VERDICT_VARIANTS[verdict] };
}
