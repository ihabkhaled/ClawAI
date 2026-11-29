import { useQuery } from '@tanstack/react-query';

import { useAttachmentFileMeta } from '@/hooks/files/use-attachment-file-meta';
import { useTranslation } from '@/lib/i18n';
import { filesRepository } from '@/repositories/files/files.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseFileChunksReturn } from '@/types/file.types';

/** The text pieces the "view chunks" dialog shows, with the file's name. */
export function useFileChunks(fileId: string | null): UseFileChunksReturn {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: queryKeys.files.chunks(fileId ?? ''),
    queryFn: () => filesRepository.getChunks(fileId ?? ''),
    enabled: !!fileId,
  });
  const { file } = useAttachmentFileMeta(fileId ?? '');
  const chunks = query.data ?? [];

  return {
    t,
    chunks,
    isLoading: query.isLoading,
    isShortened: chunks.some((chunk) => chunk.truncated === true),
    filename: file?.filename ?? t('files.fileFallback'),
  };
}
