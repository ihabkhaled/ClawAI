import { type FileManageItem, type FileManageRow } from '../types/file-manage.types';

export function toFileManageItem(row: FileManageRow): FileManageItem {
  return {
    fileId: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt.toISOString(),
  };
}
