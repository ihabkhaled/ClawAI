import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  WATCHDOG_REASON_MAX_LENGTH,
  WATCHDOG_RESOLUTION_LABEL_KEYS,
} from '@/constants/watchdog-triage.constants';
import { WatchdogResolution } from '@/enums/watchdog-resolution.enum';
import type { WatchdogTriageResolveProps } from '@/types/watchdog-triage.types';
import { formatDateTimeSafe } from '@/utilities';

export function WatchdogTriageResolve({
  record,
  resolve,
  disabled,
  t,
}: WatchdogTriageResolveProps): ReactElement {
  const blocked = disabled || !resolve.canSubmit;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h4 className="font-medium">{t('adminWatchdog.triage.resolve.title')}</h4>
      {record === null ? null : (
        <div data-testid="watchdog-resolution" className="[overflow-wrap:anywhere]">
          <p className="font-medium">{t(WATCHDOG_RESOLUTION_LABEL_KEYS[record.resolution])}</p>
          <p dir="auto" className="whitespace-pre-wrap">
            {record.reason}
          </p>
          <p className="text-muted-foreground">
            {t('adminWatchdog.triage.byline', {
              author: record.authorId,
              time: formatDateTimeSafe(record.at),
            })}
          </p>
        </div>
      )}
      <Textarea
        dir="auto"
        rows={2}
        value={resolve.reason}
        maxLength={WATCHDOG_REASON_MAX_LENGTH}
        disabled={disabled}
        aria-label={t('adminWatchdog.triage.resolve.reason')}
        placeholder={t('adminWatchdog.triage.resolve.reason')}
        onChange={(event) => resolve.setReason(event.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11 h-auto whitespace-normal"
          onClick={() => resolve.resolve(WatchdogResolution.FALSE_POSITIVE)}
          disabled={blocked}
        >
          {t('adminWatchdog.triage.resolve.markFalsePositive')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11 h-auto whitespace-normal"
          onClick={() => resolve.resolve(WatchdogResolution.HANDLED)}
          disabled={blocked}
        >
          {t('adminWatchdog.triage.resolve.markHandled')}
        </Button>
      </div>
    </div>
  );
}
