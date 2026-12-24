import { Loader2, RefreshCw, XCircle } from 'lucide-react';

import { FileResultNotes } from '@/components/chat/file-result-notes';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { FileErrorCardProps } from '@/types/file-card.types';

export function FileErrorState({
  status,
  detail,
  isRetrying,
  notes,
  onRetry,
}: FileErrorCardProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <div
      className="border-destructive/30 bg-card rounded-xl border p-4"
      role="alert"
      data-testid="file-failed"
    >
      <div className="flex items-center gap-2">
        <XCircle className="text-destructive h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="text-destructive min-w-0 text-sm font-medium">{status}</span>
      </div>
      <div className="text-muted-foreground mt-1 text-xs break-words">{detail}</div>
      <FileResultNotes notes={notes} />
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11 mt-3 gap-1.5 text-xs"
          disabled={isRetrying}
          onClick={onRetry}
          data-testid="file-retry"
        >
          {isRetrying ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {t('common.retry')}
        </Button>
      ) : null}
    </div>
  );
}
