'use client';

import { DeliveredFiles } from '@/components/chat/delivered-files';
import { FileResultNotes } from '@/components/chat/file-result-notes';
import { useTranslation } from '@/lib/i18n';
import type { FileTransformNoticeProps } from '@/types/file-studio.types';
import { displayFileName, fileErrorDetail } from '@/utilities/file-card.utility';
import { fileResultNotes } from '@/utilities/file-result-notes.utility';

/**
 * The reply when files were converted, edited, merged or compared: every file that was made, what could not be made
 * and why, and what to check. Built from the stored result, so a reload shows the same card.
 */
export function FileTransformNotice({
  view,
  messageId,
}: FileTransformNoticeProps): React.ReactElement {
  const { t, locale } = useTranslation();
  const notes = new Set(view.infos.flatMap((info) => fileResultNotes(info, locale, t)));
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="file-transform">
      {view.failures.map((failure) => (
        <div
          key={failure.label}
          className="border-destructive/30 bg-card rounded-xl border p-3 text-sm [overflow-wrap:anywhere] first:mt-2"
          role="alert"
        >
          <p className="text-destructive font-medium">
            {t('chat.fileCard.outputs.notMade', { format: failure.label })}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {fileErrorDetail(failure.errorCode, failure.errorParams, messageId, t, locale)}
          </p>
        </div>
      ))}
      {view.files.length > 0 ? <DeliveredFiles files={view.files} /> : null}
      {view.missed.length > 0 ? (
        <div className="text-muted-foreground text-xs" data-testid="file-missed">
          <p className="font-medium">{t('chat.fileCard.outputs.missedTitle')}</p>
          <ul className="list-disc ps-5 [overflow-wrap:anywhere]">
            {view.missed.map((miss, index) => (
              // Two files of a batch may carry the same name.
              <li key={`${String(index)}:${miss.label}`}>
                <bdi className="font-medium">{displayFileName(miss.label)}</bdi>{' '}
                <span>
                  {fileErrorDetail(miss.errorCode, miss.errorParams, messageId, t, locale)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <FileResultNotes lossNotes={view.lossNotes} notes={[...notes]} />
    </div>
  );
}
