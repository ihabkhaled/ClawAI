import type { ReactElement } from 'react';

import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  WatchdogAlertDetailData,
  WatchdogAlertRequestProps,
} from '@/types/watchdog-attack.types';
import {
  getWatchdogResponseFields,
  getWatchdogWhatFields,
  getWatchdogWhoFields,
} from '@/utilities/watchdog-alert-detail.utility';
import {
  getWatchdogNextStepKey,
  getWatchdogOutcomePill,
} from '@/utilities/watchdog-attack-outcome.utility';

/** The statement a database alert caught: plain text, so it can never render as markup. */
function WatchdogAlertQuerySection({
  query,
  t,
}: {
  query: NonNullable<WatchdogAlertDetailData['query']>;
  t: TranslateFunction;
}): ReactElement {
  return (
    <WatchdogDetailSection
      title={t('adminWatchdog.attack.detail.query')}
      fields={[
        {
          label: t('adminWatchdog.attack.detail.database'),
          value: query.database ?? '—',
        },
        {
          label: t('adminWatchdog.attack.detail.matches'),
          value: query.matchedPatterns.join('\n') || '—',
        },
      ]}
    >
      <pre className="bg-muted max-h-64 max-w-full overflow-auto rounded-md p-2 text-xs break-words whitespace-pre-wrap">
        {query.statement}
      </pre>
    </WatchdogDetailSection>
  );
}

/** Who sent the request, what it asked for and what the server answered. */
export function WatchdogAlertRequest({ alert, data, t }: WatchdogAlertRequestProps): ReactElement {
  const { evidence } = data;
  const outcome = data.alert.outcome ?? alert.outcome ?? null;
  const kind = data.alert.kind ?? alert.kind ?? null;
  const meaningKey = outcome === null ? null : getWatchdogOutcomePill(outcome).meaningKey;
  const nextStepKey = getWatchdogNextStepKey(kind, outcome);
  const query = data.query ?? null;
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
      {query === null ? null : <WatchdogAlertQuerySection query={query} t={t} />}
      <WatchdogDetailSection
        title={t('adminWatchdog.attack.detail.outcome')}
        fields={evidence === null ? undefined : getWatchdogResponseFields(t, evidence)}
      >
        <div className="flex flex-col items-start gap-1">
          <WatchdogOutcomePill outcome={outcome} kind={kind} t={t} />
          {outcome === null ? (
            <p className="text-muted-foreground">{t('adminWatchdog.attack.detail.noOutcome')}</p>
          ) : null}
          {meaningKey === null ? null : <p>{t(meaningKey)}</p>}
          <p className="text-muted-foreground">{t(nextStepKey)}</p>
        </div>
      </WatchdogDetailSection>
    </>
  );
}
