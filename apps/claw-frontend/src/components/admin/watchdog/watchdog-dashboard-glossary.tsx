import type { ReactElement } from 'react';

import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import { Badge } from '@/components/ui/badge';
import {
  WATCHDOG_GLOSSARY_ID,
  WATCHDOG_OUTCOME_MEANING_KEYS,
} from '@/constants/watchdog-attack.constants';
import type { WatchdogDashboardGlossaryProps } from '@/types/watchdog-dashboard.types';
import { openWatchdogGlossaryIfTargeted } from '@/utilities/watchdog-glossary.utility';

/** Every pill on this page with its meaning in words, for a phone where nothing can be hovered. */
export function WatchdogDashboardGlossary({ t }: WatchdogDashboardGlossaryProps): ReactElement {
  return (
    <details
      id={WATCHDOG_GLOSSARY_ID}
      ref={openWatchdogGlossaryIfTargeted}
      className="border-border rounded-md border p-3"
    >
      <summary className="touch:min-h-11 cursor-pointer text-sm font-semibold">
        {t('adminWatchdog.dashboard.help.title')}
      </summary>
      <dl className="mt-2 flex flex-col gap-2 text-sm">
        {Object.entries(WATCHDOG_OUTCOME_MEANING_KEYS).map(([outcome, meaningKey]) => (
          <div key={outcome} className="flex flex-wrap items-center gap-2">
            <dt>
              <WatchdogOutcomePill outcome={outcome} t={t} withHelp={false} withResult={false} />
            </dt>
            <dd>{t(meaningKey)}</dd>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <dt>
            <Badge variant="secondary">{t('adminWatchdog.dashboard.attackers.banned')}</Badge>
          </dt>
          <dd>{t('adminWatchdog.dashboard.help.banned')}</dd>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <dt>
            <Badge variant="warning">{t('adminWatchdog.dashboard.attackers.notBanned')}</Badge>
          </dt>
          <dd>{t('adminWatchdog.dashboard.help.notBanned')}</dd>
        </div>
      </dl>
    </details>
  );
}
