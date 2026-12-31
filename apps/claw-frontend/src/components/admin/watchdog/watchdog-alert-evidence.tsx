import type { ReactElement } from 'react';

import { WatchdogAlertEvidenceRow } from '@/components/admin/watchdog/watchdog-alert-evidence-row';
import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import type { WatchdogAlertEvidenceProps } from '@/types/watchdog-attack.types';
import {
  getWatchdogEvidenceReasonKey,
  getWatchdogEvidenceStateKey,
  groupWatchdogLogRows,
} from '@/utilities/watchdog-alert-evidence.utility';

/** The log lines saved around an alert, one group per source, and why there are none. */
export function WatchdogAlertEvidence({
  logEvidence,
  t,
}: WatchdogAlertEvidenceProps): ReactElement | null {
  if (logEvidence === null || logEvidence === undefined) {
    return null;
  }
  const sources = groupWatchdogLogRows(logEvidence.rows);
  return (
    <WatchdogDetailSection title={t('adminWatchdog.attack.logs.title')}>
      <div className="flex min-w-0 flex-col gap-2" data-testid="watchdog-alert-evidence">
        <p>{t(getWatchdogEvidenceStateKey(logEvidence))}</p>
        {logEvidence.reason === null ? null : (
          <p>{t(getWatchdogEvidenceReasonKey(logEvidence.reason))}</p>
        )}
        {logEvidence.truncated ? <p>{t('adminWatchdog.attack.logs.truncated')}</p> : null}
        {sources.length === 0 ? null : (
          <>
            <p className="text-muted-foreground">{t('adminWatchdog.attack.logs.forged')}</p>
            <div className="flex max-h-96 min-w-0 flex-col gap-2 overflow-auto">
              {sources.map(({ service, rows }) => (
                <section
                  key={service}
                  className="flex min-w-0 flex-col gap-1"
                  data-testid="watchdog-evidence-source"
                >
                  <h4 dir="ltr" className="font-semibold break-all">
                    {service}
                  </h4>
                  <ul className="flex flex-col gap-1">
                    {rows.map((row, index) => (
                      <WatchdogAlertEvidenceRow
                        key={`${row.time}-${String(index)}`}
                        row={row}
                        t={t}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </WatchdogDetailSection>
  );
}
