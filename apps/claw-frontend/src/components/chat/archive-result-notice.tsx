'use client';

import { MessageAttachments } from '@/components/chat/message-attachments';
import { useTranslation } from '@/lib/i18n';
import type { ArchiveResultNoticeProps } from '@/types/archive-result.types';

/**
 * The reply when an uploaded archive was opened or re-packed, or could not be (ADR-312): one
 * translated sentence from the stored result, and the delivered file with its download button.
 */
export function ArchiveResultNotice({ result }: ArchiveResultNoticeProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <section role="status" className="flex min-w-0 flex-col gap-2" data-testid="archive-result">
      <p className="break-words">
        {t(`archive.results.${result.code}`, {
          source: result.sourceName,
          output: result.outputName,
          count: result.fileCount,
        })}
      </p>
      {result.encrypted ? (
        <p className="text-muted-foreground text-sm">
          {t(result.weakEncryption ? 'archive.weakEncryptionNote' : 'archive.encryptedNote')}
        </p>
      ) : null}
      {result.skippedCount > 0 ? (
        <div className="text-muted-foreground text-sm">
          <p>{t('archive.skippedNote', { count: result.skippedCount })}</p>
          <ul className="list-disc ps-5">
            {result.skippedPaths.map((path) => (
              <li key={path} className="break-all" dir="auto">
                {path}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {result.reasonCode === null ? null : (
        <p className="text-muted-foreground text-sm">
          {t('archive.reasonNote', { reason: result.reasonCode })}
        </p>
      )}
      <MessageAttachments fileIds={result.fileIds} />
    </section>
  );
}
