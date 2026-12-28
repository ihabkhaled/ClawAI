import type { ReactElement } from 'react';

import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import type { WatchdogAlertRequestProps } from '@/types/watchdog-attack.types';
import {
  getWatchdogResponseFields,
  getWatchdogWhatFields,
  getWatchdogWhoFields,
} from '@/utilities/watchdog-alert-detail.utility';
import { getWatchdogOutcomePill } from '@/utilities/watchdog-attack-outcome.utility';

/** Who sent the request, what it asked for and what the server answered. */
export function WatchdogAlertRequest({ alert, data, t }: WatchdogAlertRequestProps): ReactElement {
  const { evidence } = data;
  const outcome = data.alert.outcome ?? alert.outcome ?? null;
  const kind = data.alert.kind ?? alert.kind ?? null;
  const meaningKey = outcome === null ? null : getWatchdogOutcomePill(outcome).meaningKey;
  return (
    <>
      <WatchdogDetailSection
        title={t('adminWatchdog.attack.detail.who')}
        fields={getWatchdogWhoFields(t, data.alert.source ?? alert.source ?? null, evidence)}
      />
      <WatchdogDetailSection
        title={t('adminWatchdog.attack.detail.what')}
        fields={evidence === null ? undefined : getWatchdogWhatFields(t, evidence)}
      >
        {evidence === null ? (
          <p className="text-muted-foreground">{t('adminWatchdog.attack.detail.noEvidence')}</p>
        ) : null}
      </WatchdogDetailSection>
      <WatchdogDetailSection
        title={t('adminWatchdog.attack.detail.outcome')}
        fields={evidence === null ? undefined : getWatchdogResponseFields(t, evidence)}
      >
        {outcome === null ? (
          <p className="text-muted-foreground">{t('adminWatchdog.attack.detail.noOutcome')}</p>
        ) : (
          <div className="flex flex-col items-start gap-1">
            <WatchdogOutcomePill outcome={outcome} kind={kind} t={t} />
            {meaningKey === null ? null : <p>{t(meaningKey)}</p>}
          </div>
        )}
      </WatchdogDetailSection>
    </>
  );
}
