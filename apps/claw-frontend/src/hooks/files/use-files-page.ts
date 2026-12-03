import { useState, useCallback } from 'react';

import { usePagination } from '@/hooks/use-pagination';
import { useTranslation } from '@/lib/i18n';
import { uploadFileSchema } from '@/lib/validation/file.schema';
import { logger } from '@/utilities';
import { resolveUploadMimeType } from '@/utilities/upload-mime.utility';

import { useDeleteFile } from './use-delete-file';
import { useFileDeleteConfirm } from './use-file-delete-confirm';
import { useFiles } from './use-files';
import { useUploadFile } from './use-upload-file';

export function useFilesPage() {
  const [viewingChunksId, setViewingChunksId] = useState<string | null>(null);
  const [fileValidationError, setFileValidationError] = useState<string | null>(null);
  const [uploadingFilename, setUploadingFilename] = useState<string | null>(null);

  const { t } = useTranslation();
  // Top-level files only, one page at a time: an archive's extracted files are
  // shown inside its row, so they no longer push everything else off page 1.
  const { page, pageSize, goToPage, setPageSize } = usePagination();
  const { files, meta, isLoading, isError, error } = useFiles({ page, limit: pageSize });
  const {
    uploadFile,
    isPending: isUploadPending,
    progressPercent: uploadProgress,
  } = useUploadFile();
  const { deleteFile, isPending: isDeletePending } = useDeleteFile();

  const handleFileSelected = useCallback(
    (file: File) => {
      logger.info({
        component: 'files',
        action: 'file-selected',
        message: 'File selected for upload',
        details: { filename: file.name, sizeBytes: file.size },
      });
      const result = uploadFileSchema.safeParse({
        filename: file.name,
        mimeType: resolveUploadMimeType(file),
        sizeBytes: file.size,
      });
      if (!result.success) {
        setFileValidationError(result.error.issues[0]?.message ?? 'Invalid file');
        return;
      }
      setFileValidationError(null);
      setUploadingFilename(file.name);
      uploadFile(file, { onSettled: () => setUploadingFilename(null) });
    },
    [uploadFile],
  );

  const deleteConfirm = useFileDeleteConfirm(files, deleteFile);

  const handleViewChunks = useCallback((id: string) => {
    setViewingChunksId(id);
  }, []);

  const handleCloseChunks = useCallback(() => {
    setViewingChunksId(null);
  }, []);

  return {
    t,
    files,
    meta,
    page,
    pageSize,
    goToPage,
    setPageSize,
    isLoading,
    isError,
    error,
    handleFileSelected,
    isUploadPending,
    fileValidationError,
    uploadProgress,
    uploadingFilename,
    handleDelete: deleteConfirm.requestDelete,
    deleteConfirmDialogProps: deleteConfirm.confirmDialogProps,
    isDeletePending,
    viewingChunksId,
    handleViewChunks,
    handleCloseChunks,
  };
}
