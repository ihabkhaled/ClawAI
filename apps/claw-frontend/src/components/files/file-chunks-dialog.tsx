import type { ReactNode } from 'react';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useFileChunks } from '@/hooks/files/use-file-chunks';
import type { FileChunksDialogProps } from '@/types';

export function FileChunksDialog({ fileId, onClose }: FileChunksDialogProps) {
  const { t, chunks, isLoading, isShortened, filename } = useFileChunks(fileId);
  let content: ReactNode;

  if (isLoading) {
    content = (
      <div className="space-y-3">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  } else if (chunks.length === 0) {
    content = (
      <p className="text-muted-foreground py-8 text-center text-sm">{t('files.noChunks')}</p>
    );
  } else {
    content = (
      <div className="space-y-3">
        {chunks.map((chunk) => (
          <div key={chunk.id} className="rounded-lg border p-3">
            <p className="text-muted-foreground mb-1 text-xs font-medium">
              {t('files.chunkIndex', { index: chunk.chunkIndex + 1 })}
            </p>
            <p className="text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">{chunk.content}</p>
          </div>
        ))}
        {isShortened ? (
          <p className="text-muted-foreground text-center text-xs">
            {t('chat.attachment.previewTruncated')}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <Dialog open={!!fileId} onOpenChange={() => onClose()}>
      <DialogContent className="max-h-[calc(100dvh-1rem)] overflow-hidden sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="break-words">
            {t('files.chunksTitle', { filename, count: chunks.length })}
          </DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pe-1">{content}</div>
      </DialogContent>
    </Dialog>
  );
}
