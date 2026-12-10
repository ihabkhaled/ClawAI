import type { ReactElement } from 'react';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Button } from '@/components/ui/button';
import type { WatchdogQueryStateProps } from '@/types/watchdog-triage.types';

/** The loading line, or the failure with a retry; nothing once the data is there. */
export function WatchdogQueryStateNotice({
  state,
  loadingLabel,
  failedLabel,
  t,
}: WatchdogQueryStateProps): ReactElement | null {
  if (state.isLoading) {
    return <LoadingSpinner className="min-h-16" label={loadingLabel} />;
  }
  if (!state.isError) {
    return null;
  }
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
      <p>{state.error === null ? failedLabel : t(state.error.messageKey)}</p>
      <Button type="button" variant="outline" size="sm" onClick={state.retry}>
        {t('common.retry')}
      </Button>
    </div>
  );
}
