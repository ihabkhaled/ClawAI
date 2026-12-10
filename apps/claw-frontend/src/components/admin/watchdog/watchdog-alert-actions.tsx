import Link from 'next/link';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { WATCHDOG_BAN_STATUS_COMMAND } from '@/constants/watchdog-attack.constants';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import type { WatchdogAlertActionsProps } from '@/types/watchdog-attack.types';
import { buildWatchdogLogSearchCommand } from '@/utilities/watchdog-alert-detail.utility';
import { buildWatchdogEventsLink } from '@/utilities/watchdog-explorer-url.utility';

/** Copy and navigate only: nothing here runs a command or changes anything. */
export function WatchdogAlertActions({
  data,
  source,
  onCopy,
  t,
}: WatchdogAlertActionsProps): ReactElement {
  const logCommand = buildWatchdogLogSearchCommand(source);
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="watchdog-alert-actions">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="touch:min-h-11"
        onClick={() => onCopy(JSON.stringify(data, null, 2))}
      >
        {t('adminWatchdog.attack.actions.copyJson')}
      </Button>
      {source === null ? null : (
        <Button asChild variant="outline" size="sm" className="touch:min-h-11">
          <Link href={buildWatchdogEventsLink(WatchdogFilterField.SOURCE, source, '')}>
            {t('adminWatchdog.attack.actions.openEvents')}
          </Link>
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="touch:min-h-11"
        onClick={() => onCopy(WATCHDOG_BAN_STATUS_COMMAND)}
      >
        {t('adminWatchdog.attack.actions.copyBanCommand')}
      </Button>
      {logCommand === null ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11"
          onClick={() => onCopy(logCommand)}
        >
          {t('adminWatchdog.attack.actions.copyLogCommand')}
        </Button>
      )}
    </div>
  );
}
