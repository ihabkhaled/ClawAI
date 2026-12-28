import type { VariantProps } from 'class-variance-authority';

import type { badgeVariants } from '@/components/ui/badge';
import {
  WATCHDOG_NO_CONTENT_OUTCOMES,
  WATCHDOG_OUTCOME_GROUPS,
  WATCHDOG_OUTCOME_LABEL_KEYS,
  WATCHDOG_OUTCOME_MEANING_KEYS,
  WATCHDOG_SUCCESS_KINDS,
} from '@/constants/watchdog-attack.constants';
import { WatchdogAttackOutcome } from '@/enums/watchdog-attack-outcome.enum';
import { WatchdogAttackResult } from '@/enums/watchdog-attack-result.enum';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import { WatchdogOutcomeGroup } from '@/enums/watchdog-outcome-group.enum';
import type { WatchdogOutcomeTile } from '@/types/watchdog-attack.types';
import type { WatchdogFacetValue } from '@/types/watchdog-explorer.types';
import { buildWatchdogEventsLink } from '@/utilities/watchdog-explorer-url.utility';

type BadgeVariant = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

/** No-content outcomes are muted, never green: a refused request is not proof of safety. */
const OUTCOME_VARIANTS: Readonly<Record<WatchdogAttackOutcome, BadgeVariant>> = {
  [WatchdogAttackOutcome.REFUSED_AT_EDGE]: 'secondary',
  [WatchdogAttackOutcome.RATE_LIMITED]: 'secondary',
  [WatchdogAttackOutcome.REFUSED]: 'secondary',
  [WatchdogAttackOutcome.NOT_FOUND]: 'secondary',
  [WatchdogAttackOutcome.REDIRECTED]: 'secondary',
  [WatchdogAttackOutcome.SERVED]: 'destructive',
  [WatchdogAttackOutcome.SERVER_ERROR]: 'warning',
  [WatchdogAttackOutcome.UNKNOWN]: 'warning',
};

/** A word this page does not know is printed as it came, in the "needs a look" tone. */
export function getWatchdogOutcomePill(raw: string): {
  labelKey: string | null;
  meaningKey: string | null;
  variant: BadgeVariant;
} {
  const outcome = Object.values(WatchdogAttackOutcome).find((value) => value === raw);
  if (outcome === undefined) {
    return { labelKey: null, meaningKey: null, variant: 'warning' };
  }
  return {
    labelKey: WATCHDOG_OUTCOME_LABEL_KEYS[outcome],
    meaningKey: WATCHDOG_OUTCOME_MEANING_KEYS[outcome],
    variant: OUTCOME_VARIANTS[outcome],
  };
}

/**
 * "Refused" and "served" are always shown; "needs review" only when it counts something. Each tile
 * links to the events behind its number.
 */
export function buildWatchdogOutcomeTiles(
  facet: readonly WatchdogFacetValue[],
  since: string,
): WatchdogOutcomeTile[] {
  return Object.values(WatchdogOutcomeGroup)
    .map((group) => {
      const outcomes: readonly string[] = WATCHDOG_OUTCOME_GROUPS[group];
      const count = facet
        .filter((entry) => outcomes.includes(entry.value))
        .reduce((sum, entry) => sum + entry.count, 0);
      return {
        group,
        count,
        href: buildWatchdogEventsLink(WatchdogFilterField.OUTCOME, outcomes, since),
      };
    })
    .filter((tile) => tile.group !== WatchdogOutcomeGroup.REVIEW || tile.count > 0);
}

/**
 * What the evidence allows us to say about one event. A successful kind is proof whatever the
 * outcome says; an outcome with no content means it failed; anything else cannot be proven.
 */
export function getWatchdogAttackResult(
  kind: string | null | undefined,
  outcome: string | null | undefined,
): WatchdogAttackResult | null {
  const kinds = (kind ?? '').split('+');
  if (kinds.some((part) => WATCHDOG_SUCCESS_KINDS.includes(part))) {
    return WatchdogAttackResult.SUCCEEDED;
  }
  if (outcome === null || outcome === undefined || outcome === '') {
    return null;
  }
  if (WATCHDOG_NO_CONTENT_OUTCOMES.includes(outcome)) {
    return WatchdogAttackResult.FAILED;
  }
  return WatchdogAttackResult.CANNOT_PROVE;
}

/**
 * Whose problem this is, in one sentence. It follows the result badge, so the two never disagree:
 * only proof of success is ours to fix, and anything unproven is settled by the log.
 */
export function getWatchdogNextStepKey(
  kind: string | null | undefined,
  outcome: string | null | undefined,
): string {
  const result = getWatchdogAttackResult(kind, outcome);
  if (result === WatchdogAttackResult.SUCCEEDED) {
    return 'adminWatchdog.attack.nextStep.systemProblem';
  }
  if (result === WatchdogAttackResult.FAILED) {
    return 'adminWatchdog.attack.nextStep.failedAttempt';
  }
  return 'adminWatchdog.attack.nextStep.unproven';
}
