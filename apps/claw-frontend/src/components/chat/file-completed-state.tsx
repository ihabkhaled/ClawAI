import { Clock, Download, Loader2 } from 'lucide-react';

import { FileResultNotes } from '@/components/chat/file-result-notes';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { FileCompletedStateProps } from '@/types';
import type { FileCompletedCardExtras } from '@/types/file-card.types';
import {
  displayFileName,
  fileActionName,
  formatFileSizeForLocale,
} from '@/utilities/file-card.utility';
import { getFileTypeDescriptor } from '@/utilities/file-type-icon.utility';
import { pluralText } from '@/utilities/plural-text.utility';

export function FileCompletedState({
  filename,
  title,
  description,
  format,
  sizeBytes,
  minutesLeft,
  isDownloading,
  downloadFailed,
  onDownload,
  mimeType,
  lossNotes,
  notes,
}: FileCompletedStateProps & FileCompletedCardExtras): React.ReactElement {
  const { t, locale } = useTranslation();
  const name = displayFileName(filename);
  const sizeLabel = sizeBytes ? formatFileSizeForLocale(sizeBytes, locale) : '';
  const { Icon, tone } = getFileTypeDescriptor(mimeType ?? '', name);

  return (
    <div className="border-border rounded-xl border p-4" data-testid="file-completed">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${tone}`}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="w-fit max-w-full truncate text-sm font-medium"
              dir="auto"
              title={title ?? name}
            >
              {title ?? name}
            </div>
            {description ? (
              <p
                className="text-muted-foreground line-clamp-2 w-fit max-w-full text-xs"
                dir="auto"
                data-testid="file-description"
              >
                {description}
              </p>
            ) : null}
            <div className="text-muted-foreground flex flex-wrap gap-x-1 text-xs">
              {title ? (
                <>
                  <bdi className="max-w-full truncate">{name}</bdi>
                  <span aria-hidden="true">{'\u00b7'}</span>
                </>
              ) : null}
              <bdi>{format.toUpperCase()}</bdi>
              {sizeLabel ? (
                <>
                  <span aria-hidden="true">{'\u00b7'}</span>
                  <bdi>{sizeLabel}</bdi>
                </>
              ) : null}
            </div>
            {minutesLeft !== null ? (
              <div className="text-muted-foreground mt-0.5 flex items-center gap-1 text-xs">
                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                {pluralText(t, locale ?? 'en', 'chat.fileCard.minutesLeft', minutesLeft)}
              </div>
            ) : null}
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11 w-full gap-1.5 text-xs sm:w-auto"
          disabled={isDownloading}
          aria-label={fileActionName(t('common.download'), filename)}
          onClick={onDownload}
          data-testid="file-download"
        >
          {isDownloading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {t('common.download')}
        </Button>
      </div>
      <FileResultNotes lossNotes={lossNotes} notes={notes} />
      {downloadFailed ? (
        <p className="text-destructive mt-2 text-xs dark:text-red-400" role="alert">
          {t('chat.fileDownloadFailed')}
        </p>
      ) : null}
    </div>
  );
}
