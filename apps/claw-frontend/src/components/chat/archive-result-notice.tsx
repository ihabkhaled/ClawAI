'use client';

import { ArchiveResultCode } from '@claw/shared-types';

import { MessageAttachments } from '@/components/chat/message-attachments';
import { ARCHIVE_BAR_TEXT_KEYS } from '@/constants/archive.constants';
import { useTranslation } from '@/lib/i18n';
import type { ArchiveResultNoticeProps } from '@/types/archive-result.types';
import { displayFileName } from '@/utilities/file-card.utility';

/**
 * The reply when an uploaded archive was opened or re-packed, or could not be (ADR-312): one
 * translated sentence from the stored result, and the delivered file with its download button.
 */
export function ArchiveResultNotice({ result }: ArchiveResultNoticeProps): React.ReactElement {
  const { t } = useTranslation();
  // An account that may not use files is told so plainly; the code is not a reason to show.
  const barKey =
    result.code === ArchiveResultCode.FAILED && result.reasonCode !== null
      ? ARCHIVE_BAR_TEXT_KEYS.get(result.reasonCode)
      : undefined;
  return (
    <section role="status" className="flex min-w-0 flex-col gap-2" data-testid="archive-result">
      <p className="break-words">
        {barKey === undefined
          ? t(`archive.results.${result.code}`, {
              source: displayFileName(result.sourceName),
              output: displayFileName(result.outputName),
              count: result.fileCount,
            })
          : t(barKey)}
      </p>
      {result.encrypted ? (
        <p className="text-muted-foreground text-sm">
          {t(result.weakEncryption ? 'archive.weakEncryptionNote' : 'archive.encryptedNote')}
        </p>
      ) : null}
      {result.lostLock ? (
        <p className="text-muted-foreground text-sm">{t('archive.noPasswordNote')}</p>
      ) : null}
      {result.skippedCount > 0 ? (
        <div className="text-muted-foreground text-sm">
          <p>{t('archive.skippedNote', { count: result.skippedCount })}</p>
          <ul className="list-disc ps-5">
            {result.skippedPaths.map((path) => (
              // The direction belongs to the name: on the item it moves the bullet to the wrong side.
              <li key={path} className="break-all">
                <bdi>{displayFileName(path)}</bdi>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {result.reasonCode === null || barKey !== undefined ? null : (
        <p className="text-muted-foreground text-sm">
          {t('archive.reasonNote', { reason: result.reasonCode })}
        </p>
      )}
      <MessageAttachments fileIds={result.fileIds} isDelivered />
    </section>
  );
}
