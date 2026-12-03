'use client';

import { Download, FileText } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { useFileDownload } from '@/hooks/chat/use-file-download';
import type { GmailAttachmentRowProps } from '@/types/gmail.types';
import { formatBytes } from '@/utilities/format-bytes.utility';

/**
 * One stored attachment. The bytes sit behind the session token, so a plain link would answer 401:
 * the click fetches them and saves them through `saveBlobDownload`, which retypes anything a browser
 * would render, so a mailed HTML or SVG file never opens as a page of this app.
 */
export function GmailAttachmentRow({ attachment, t }: GmailAttachmentRowProps): ReactElement {
  const { download, isDownloading, failed } = useFileDownload();
  return (
    <li className="border-border bg-card rounded-md border px-2 py-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span className="truncate" title={attachment.filename}>
            {attachment.filename}
          </span>
          <span className="text-muted-foreground">{formatBytes(attachment.sizeBytes)}</span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={t('gmail.message.download', { name: attachment.filename })}
          isLoading={isDownloading}
          onClick={() => {
            void download(
              `/api/v1/files/download/${encodeURIComponent(attachment.fileServiceFileId)}`,
              attachment.filename,
            );
          }}
        >
          <Download className="size-3.5" aria-hidden />
        </Button>
      </div>
      {failed ? (
        <p role="alert" className="text-destructive mt-1">
          {t('gmail.message.downloadFailed')}
        </p>
      ) : null}
    </li>
  );
}
