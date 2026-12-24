'use client';

import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { FileDeleteStatus } from '@/enums/file-delete-status.enum';
import { useFileDeleteCard } from '@/hooks/chat/use-file-delete-card';
import { useTranslation } from '@/lib/i18n';
import type { FileDeleteCardProps } from '@/types/file-studio.types';
import { displayFileName, formatFileSizeForLocale } from '@/utilities/file-card.utility';
import { fileDeleteOutcomeText } from '@/utilities/file-delete-request.utility';
import { focusWhenShown } from '@/utilities/focus-when-shown.utility';

/** "Delete these files?": the exact list, the warning, and two buttons. Only the user's own click deletes. */
export function FileDeleteCard({
  request,
  messageId,
  threadId,
}: FileDeleteCardProps): React.ReactElement {
  const { t, locale } = useTranslation();
  const card = useFileDeleteCard(messageId, threadId);
  if (request.status !== FileDeleteStatus.NEEDS_CONFIRM) {
    return (
      <p
        ref={card.isAnswered ? focusWhenShown : undefined}
        tabIndex={-1}
        role="status"
        className="[overflow-wrap:anywhere]"
        data-testid="file-delete-outcome"
      >
        {fileDeleteOutcomeText(request, t)}
      </p>
    );
  }
  return (
    <section
      aria-label={t('chat.fileCard.remove.title')}
      className="border-destructive/30 flex min-w-0 flex-col gap-3 rounded-xl border p-4"
      data-testid="file-delete-card"
    >
      <div className="flex items-start gap-2">
        <Trash2 className="text-destructive mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="font-medium">{t('chat.fileCard.remove.title')}</p>
          <p className="text-muted-foreground text-xs">{t('chat.fileCard.remove.warning')}</p>
        </div>
      </div>
      <ul className="flex max-h-60 min-w-0 flex-col gap-1 overflow-y-auto text-sm">
        {request.items.map((item) => (
          <li key={item.fileId} className="[overflow-wrap:anywhere]">
            <bdi className="font-medium">{displayFileName(item.filename)}</bdi>{' '}
            <bdi className="text-muted-foreground text-xs">
              {formatFileSizeForLocale(item.sizeBytes, locale)}
            </bdi>
            {item.extractedFiles > 0 ? (
              <p className="text-muted-foreground text-xs">
                {t('chat.fileCard.remove.extracted', { count: item.extractedFiles })}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      {card.failed ? (
        <p className="text-destructive text-xs dark:text-red-400" role="alert">
          {t('chat.fileCard.remove.failed')}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:min-h-11"
          disabled={card.isPending}
          onClick={card.keep}
          data-testid="file-delete-keep"
        >
          {t('chat.fileCard.remove.keep')}
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          className="touch:min-h-11"
          isLoading={card.isPending}
          onClick={card.confirm}
          data-testid="file-delete-confirm"
        >
          {t('chat.fileCard.remove.confirm', { count: request.items.length })}
        </Button>
      </div>
    </section>
  );
}
