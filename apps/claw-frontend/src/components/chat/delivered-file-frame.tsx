import { Download, Loader2 } from 'lucide-react';

import { FileNameLabel } from '@/components/chat/file-name-label';
import { Button } from '@/components/ui/button';
import { useFileDownload } from '@/hooks/chat/use-file-download';
import { useTranslation } from '@/lib/i18n';
import type { DeliveredFileFrameProps } from '@/types/file-studio.types';
import { displayFileName, fileActionName } from '@/utilities/file-card.utility';

/**
 * A picture, player or archive the chat hands back: the preview alone has no name and no way to save it, so both are
 * under it. Around a file the user attached it adds nothing.
 */
export function DeliveredFileFrame({
  fileId,
  filename,
  isDelivered,
  showsName = false,
  children,
}: DeliveredFileFrameProps): React.ReactElement {
  const { t } = useTranslation();
  const { download, isDownloading, failed } = useFileDownload();
  if (!isDelivered) {
    return <>{children}</>;
  }
  const label = t('chat.attachment.download');
  return (
    <div className="flex max-w-full min-w-0 flex-col items-start gap-1.5">
      {children}
      {showsName ? (
        <FileNameLabel filename={filename} className="max-w-64 text-sm font-medium" />
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="touch:min-h-11 h-8 gap-1 px-2 text-xs"
        disabled={isDownloading}
        aria-label={fileActionName(label, filename)}
        onClick={() => void download(`/api/v1/files/download/${fileId}`, filename)}
        data-testid="delivered-file-download"
      >
        {isDownloading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {label}
      </Button>
      {failed ? (
        <p className="text-destructive text-xs dark:text-red-400" role="alert">
          {t('chat.fileCard.outputs.downloadsFailed', { names: displayFileName(filename) })}
        </p>
      ) : null}
    </div>
  );
}
