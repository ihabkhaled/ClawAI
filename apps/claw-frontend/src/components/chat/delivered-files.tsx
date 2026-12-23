'use client';

import { Download, Loader2, Square } from 'lucide-react';

import { MessageAttachments } from '@/components/chat/message-attachments';
import { Button } from '@/components/ui/button';
import { useDownloadAllFiles } from '@/hooks/files/use-download-all-files';
import { useTranslation } from '@/lib/i18n';
import type { DeliveredFilesProps } from '@/types/file-studio.types';
import { displayFileName } from '@/utilities/file-card.utility';

/** The files a reply delivered, each with its own card, and one button for all of them when there are several. */
export function DeliveredFiles({ files }: DeliveredFilesProps): React.ReactElement {
  const { t } = useTranslation();
  const all = useDownloadAllFiles(files);
  return (
    <section aria-label={t('chat.fileCard.outputs.filesLabel')} className="min-w-0">
      <MessageAttachments fileIds={files.map((file) => file.fileId)} isDelivered />
      {files.length > 1 ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="touch:min-h-11 w-full gap-1.5 text-xs sm:w-auto"
            disabled={all.isRunning}
            onClick={all.start}
            data-testid="download-all"
          >
            {all.isRunning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span aria-live="polite">
              {all.isRunning
                ? t('chat.fileCard.outputs.downloadingAll', {
                    done: all.done,
                    total: files.length,
                  })
                : t('chat.fileCard.outputs.downloadAll', { count: files.length })}
            </span>
          </Button>
          {all.isRunning ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="touch:min-h-11 gap-1.5 text-xs"
              onClick={all.stop}
              data-testid="download-all-stop"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              {t('chat.fileCard.outputs.stopDownloads')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {all.failedNames.length > 0 ? (
        <p
          className="text-destructive mt-2 text-xs [overflow-wrap:anywhere] dark:text-red-400"
          role="alert"
        >
          {t('chat.fileCard.outputs.downloadsFailed', {
            names: all.failedNames.map(displayFileName).join(', '),
          })}
        </p>
      ) : null}
    </section>
  );
}
