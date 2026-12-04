import { Button } from '@/components/ui/button';
import type { HighlightRetryNoticeProps } from '@/types/highlight-component.types';

/** Above the wizard of a retried job: what was filled in, and what the user still has to do. */
export function HighlightRetryNotice({
  retry,
  t,
}: HighlightRetryNoticeProps): React.ReactElement | null {
  if (!retry.isRetry) {
    return null;
  }
  if (retry.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3">
        <p className="text-destructive text-sm">{t('highlights.retry.loadError')}</p>
        <Button variant="outline" size="sm" className="touch:min-h-11" onClick={retry.reload}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  return (
    <div role="status" className="border-border bg-card space-y-1 rounded-lg border p-3 text-sm">
      <p>{t(retry.isPrefilled ? 'highlights.retry.prefilled' : 'highlights.retry.loading')}</p>
      {retry.sourceNote === null ? null : (
        <p className="font-medium">{t(`highlights.retry.${retry.sourceNote}`)}</p>
      )}
    </div>
  );
}
