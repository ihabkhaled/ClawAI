import { useCallback, useState } from 'react';

import { API_BASE_URL } from '@/constants';
import type { UseFileDownloadStateResult } from '@/types/file-card.types';
import { getAccessToken, logger } from '@/utilities';
import { saveBlobDownload } from '@/utilities/file-download.utility';

/**
 * Downloads a generated file on click, with the session, as a real file.
 *
 * On click rather than eagerly: an eager fetch of an expired file failed
 * silently and left "Preparing download..." on screen forever. The path is
 * the asset proxy (`/api/v1/file-generations/.../download`); it names no
 * storage id and answers only the owner. A 410 means the hour is up (this
 * clock may lag the server's), so it is reported as expired, not as a failure.
 */
export function useFileDownload(): UseFileDownloadStateResult {
  const [isDownloading, setIsDownloading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expiredPath, setExpiredPath] = useState<string | null>(null);

  const download = useCallback(async (path: string, filename: string): Promise<void> => {
    setIsDownloading(true);
    setFailed(false);
    try {
      const url = path.startsWith('/api/') ? `${API_BASE_URL.replace('/api/v1', '')}${path}` : path;
      const token = getAccessToken();
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token ?? ''}` } });
      if (response.status === 410) {
        setExpiredPath(path);
        return;
      }
      if (!response.ok) {
        setFailed(true);
        return;
      }
      saveBlobDownload(await response.blob(), filename);
    } catch {
      logger.warn({
        component: 'chat',
        action: 'file-download-error',
        message: 'File download failed',
      });
      setFailed(true);
    } finally {
      setIsDownloading(false);
    }
  }, []);

  return { download, isDownloading, failed, expiredPath };
}
