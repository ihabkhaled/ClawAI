import type { ReactElement } from 'react';

import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import type { WatchdogAlertGuidanceProps } from '@/types/watchdog-attack.types';
import { getWatchdogGuidanceFields } from '@/utilities/watchdog-alert-detail.utility';

/** The service's own advice (English): only the labels are translated. */
export function WatchdogAlertGuidance({ guidance, t }: WatchdogAlertGuidanceProps): ReactElement {
  return (
    <WatchdogDetailSection title={t('adminWatchdog.attack.detail.guidance')}>
      {guidance === null ? (
        <p className="text-muted-foreground">{t('adminWatchdog.attack.guidance.none')}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {guidance.title === '' ? null : (
            <p dir="auto" className="font-medium break-words">
              {guidance.title}
            </p>
          )}
          <dl className="grid grid-cols-1 gap-1">
            {getWatchdogGuidanceFields(t, guidance).map(({ label, value }) => (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd dir="auto" className="break-words whitespace-pre-wrap">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </WatchdogDetailSection>
  );
}
