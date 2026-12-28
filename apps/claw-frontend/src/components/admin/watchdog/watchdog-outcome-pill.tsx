import type { ReactElement } from 'react';

import { WatchdogGlossaryLink } from '@/components/admin/watchdog/watchdog-glossary-link';
import { WatchdogResultPill } from '@/components/admin/watchdog/watchdog-result-pill';
import { Badge } from '@/components/ui/badge';
import type { WatchdogOutcomePillProps } from '@/types/watchdog-attack.types';
import {
  getWatchdogAttackResult,
  getWatchdogOutcomePill,
} from '@/utilities/watchdog-attack-outcome.utility';

/**
 * What the server answered, in words, linking to the glossary. Nothing when it was never recorded.
 * The result badge comes first: that is the answer the reader is looking for.
 */
export function WatchdogOutcomePill({
  outcome,
  kind,
  t,
  withHelp = true,
  withResult = true,
}: WatchdogOutcomePillProps): ReactElement | null {
  const result = withResult ? getWatchdogAttackResult(kind, outcome) : null;
  const hasOutcome = outcome !== null && outcome !== undefined && outcome !== '';
  if (!hasOutcome) {
    // A successful kind stands on its own: it proves the attack got through without any outcome.
    return result === null ? null : <WatchdogResultPill result={result} t={t} />;
  }
  const pill = getWatchdogOutcomePill(outcome);
  const label = pill.labelKey === null ? outcome : t(pill.labelKey);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {result === null ? null : <WatchdogResultPill result={result} t={t} />}
      {withHelp ? (
        <WatchdogGlossaryLink label={label} t={t}>
          <Badge variant={pill.variant} data-testid="watchdog-outcome-pill" data-outcome={outcome}>
            {label}
          </Badge>
        </WatchdogGlossaryLink>
      ) : (
        <Badge variant={pill.variant} data-testid="watchdog-outcome-pill" data-outcome={outcome}>
          {label}
        </Badge>
      )}
    </span>
  );
}
