import type { ReactElement } from 'react';

import { WatchdogDetailSection } from '@/components/admin/watchdog/watchdog-detail-section';
import type { WatchdogAlertContextProps } from '@/types/watchdog-attack.types';
import { formatDateTimeSafe } from '@/utilities';

/** What else the same address did in the window around this alert. */
export function WatchdogAlertContext({ context, t }: WatchdogAlertContextProps): ReactElement {
  const title = t('adminWatchdog.attack.detail.context');
  if (context === null) {
    return (
      <WatchdogDetailSection title={title}>
        <p className="text-muted-foreground">{t('adminWatchdog.attack.context.unavailable')}</p>
      </WatchdogDetailSection>
    );
  }
  return (
    <WatchdogDetailSection title={title}>
      {context.windowHours === null ? null : (
        <p className="text-muted-foreground">
          {t('adminWatchdog.attack.context.window', { hours: context.windowHours })}
        </p>
      )}
      {context.signedInAt === null ? null : (
        <p className="text-destructive font-semibold" data-testid="watchdog-alert-signed-in">
          {t('adminWatchdog.attack.context.signedIn', {
            time: formatDateTimeSafe(context.signedInAt),
          })}
        </p>
      )}
      {context.adminAccessAt === null ? null : (
        <p className="text-destructive font-semibold" data-testid="watchdog-alert-admin-access">
          {t('adminWatchdog.attack.context.adminAccess', {
            time: formatDateTimeSafe(context.adminAccessAt),
          })}
        </p>
      )}
      {context.relatedAlerts === null ? null : (
        <p>{t('adminWatchdog.attack.context.relatedAlerts', { count: context.relatedAlerts })}</p>
      )}
      {context.relatedEvents === null ? null : (
        <p>{t('adminWatchdog.attack.context.relatedEvents', { count: context.relatedEvents })}</p>
      )}
      {context.bans.length === 0 ? (
        <p className="text-muted-foreground">{t('adminWatchdog.attack.context.noBans')}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {context.bans.map((ban) => (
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
  );
}
