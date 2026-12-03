import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useChunkedUpload } from '@/hooks/files/use-chunked-upload';
import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import { logger, showToast } from '@/utilities';

export function useUploadFile() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const { upload, progress } = useChunkedUpload();

  const mutation = useMutation({
    // The chat's upload path: above 4 MB the file goes up in 2 MB pieces with retries. One request
    // holding a large file outlived the 30 s timeout on phones (2026-11-29).
    mutationFn: (file: File) => {
      logger.info({
        component: 'files',
        action: 'upload-file',
        message: 'Uploading file',
        details: { filename: file.name, sizeBytes: file.size },
      });
      return upload(file);
    },
    onSuccess: () => {
      logger.info({ component: 'files', action: 'upload-file-success', message: 'File uploaded' });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.files.lists(),
      });
      showToast.success({ title: t('files.fileUploaded') });
    },
    onError: (error: Error) => {
      logger.error({ component: 'files', action: 'upload-file-error', message: error.message });
      showToast.apiError(error, t('files.fileUploadFailed'), {
        translate: t,
        uploadSurface: true,
      });
    },
  });

  return {
    uploadFile: mutation.mutate,
    isPending: mutation.isPending,
    isError: mutation.isError,
    error: mutation.error,
    /** Percent of the upload in flight, or 0. */
    progressPercent: progress?.percent ?? 0,
  };
}
