import { useCallback, useState } from 'react';

import { FileLibraryFilter } from '@/enums/file-library-filter.enum';
import { useTranslation } from '@/lib/i18n';
import type { UploadedFile, UseFileDeleteConfirmReturn } from '@/types/file.types';
import { getFileLibraryCategory } from '@/utilities/file-library.utility';

/**
 * Deleting is permanent (an archive takes its extracted files with it), so a delete button only
 * opens the question; the request is sent by the confirm button.
 */
export function useFileDeleteConfirm(
  files: UploadedFile[],
  deleteFile: (id: string) => void,
): UseFileDeleteConfirmReturn {
  const { t } = useTranslation();
  const [pending, setPending] = useState<UploadedFile | null>(null);

  const requestDelete = useCallback(
    (id: string): void => {
      setPending(files.find((file) => file.id === id) ?? null);
    },
    [files],
  );

  const isArchive =
    pending !== null && getFileLibraryCategory(pending) === FileLibraryFilter.Archives;

  return {
    requestDelete,
    confirmDialogProps: {
      open: pending !== null,
      onOpenChange: (open) => {
        if (!open) {
          setPending(null);
        }
      },
      title: t('files.deleteConfirmTitle'),
      description: t(isArchive ? 'files.deleteArchiveConfirmDesc' : 'files.deleteConfirmDesc', {
        name: pending?.filename ?? '',
      }),
      confirmLabel: t('files.deleteFile'),
      cancelLabel: t('common.cancel'),
      onConfirm: () => {
        if (pending !== null) {
          deleteFile(pending.id);
        }
        setPending(null);
      },
    },
  };
}
