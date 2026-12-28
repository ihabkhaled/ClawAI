import type { ReactElement } from 'react';

import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import { WatchdogOutcomePill } from '@/components/admin/watchdog/watchdog-outcome-pill';
import type { WatchdogAddressProfileProps } from '@/types/watchdog-address.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

/** Bans of the address and its latest events. Summaries can quote the attacker: plain text only. */
export function WatchdogAddressHistory({ data, t }: WatchdogAddressProfileProps): ReactElement {
  return (
    <>
      <WatchdogDetailSection title={t('adminWatchdog.address.profile.bans')}>
        {data.bans.length === 0 ? (
          <p className="text-muted-foreground">{t('adminWatchdog.address.profile.none')}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {data.bans.map((ban) => (
              <li key={`${ban.at}-${ban.jail}`} className="break-all">
                {t('adminWatchdog.attack.context.ban', {
                  time: formatDateTimeSafe(ban.at),
                  jail: ban.jail,
                })}
              </li>
            ))}
          </ul>
        )}
      </WatchdogDetailSection>
      <WatchdogDetailSection title={t('adminWatchdog.address.profile.recent')}>
        {data.recent.length === 0 ? (
          <p className="text-muted-foreground">{t('adminWatchdog.address.profile.none')}</p>
        ) : (
          <ul className="flex min-w-0 flex-col gap-2">
            {data.recent.map((entry) => (
              <li
                key={entry.id}
                className="border-border flex min-w-0 flex-col gap-1 border-b pb-2"
                data-testid="watchdog-address-recent"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <time dateTime={entry.detectedAt} className="text-muted-foreground">
                    {formatDateTimeSafe(entry.detectedAt)}
                  </time>
                  <span className="min-w-0 break-words">{getWatchdogKindTitle(t, entry.kind)}</span>
                  <WatchdogOutcomePill outcome={entry.outcome} kind={entry.kind} t={t} />
                </div>
                <p dir="auto" className="min-w-0 break-all">
                  {entry.summary}
                </p>
              </li>
            ))}
          </ul>
        )}
      </WatchdogDetailSection>
    </>
  );
}
