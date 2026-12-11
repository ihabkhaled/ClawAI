import { FILE_DOWNLOAD_PATH_PATTERN } from '@/constants/image-mask-editor.constants';

/** The file id inside a `/api/v1/files/download/<id>` path, or null for anything else. */
export function fileIdFromDownloadPath(path: string | undefined): string | null {
  return FILE_DOWNLOAD_PATH_PATTERN.exec(path ?? '')?.[1] ?? null;
}
