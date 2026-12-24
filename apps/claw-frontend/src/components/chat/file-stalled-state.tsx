import { CircleAlert, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { FileStalledStateProps } from '@/types/file-card.types';

/** A job the card stopped watching: it took too long, or the file record is gone. */
export function FileStalledState({
  message,
  onCheckAgain,
}: FileStalledStateProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <div
      className="border-border rounded-xl border border-dashed p-4"
      role="status"
      data-testid="file-stalled"
    >
      <div className="text-muted-foreground flex items-start gap-2 text-sm">
        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">{message}</span>
      </div>
      {onCheckAgain ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11 mt-3 gap-1.5 text-xs"
          onClick={onCheckAgain}
          data-testid="file-check-again"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('chat.fileCard.checkAgain')}
        </Button>
      ) : null}
    </div>
  );
}
