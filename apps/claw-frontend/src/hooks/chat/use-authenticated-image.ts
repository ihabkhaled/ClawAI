import { useCallback, useEffect, useState } from 'react';

import { API_BASE_URL } from '@/constants';
import { getAccessToken, logger } from '@/utilities';
import { toSafePreviewBlob } from '@/utilities/safe-preview-blob.utility';

/** A picture behind the session token. `hasFailed` says it cannot be shown; `reload` asks again. */
export function useAuthenticatedImage(path: string | undefined) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) {
      return;
    }

    const url = path.startsWith('/api/') ? `${API_BASE_URL.replace('/api/v1', '')}${path}` : path;

    const token = getAccessToken();
    let active = true;
    let objectUrl: string | null = null;
    setHasFailed(false);

    void fetch(url, {
      headers: { Authorization: `Bearer ${token ?? ''}` },
    })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`status ${String(response.status)}`);
        }
        return response.blob();
      })
      .then((blob) => {
        if (!active) {
          return;
        }
        objectUrl = URL.createObjectURL(toSafePreviewBlob(blob));
        setBlobUrl(objectUrl);
      })
      .catch(() => {
        if (active) {
          setHasFailed(true);
        }
        logger.warn({
          component: 'chat',
          action: 'authenticated-image-error',
          message: 'Failed to fetch authenticated image',
          details: { path },
        });
      });

    return () => {
      active = false;
      if (objectUrl !== null) {
        URL.revokeObjectURL(objectUrl);
        setBlobUrl(null);
      }
    };
  }, [path, attempt]);

  const reload = useCallback(() => setAttempt((current) => current + 1), []);

  return { blobUrl, hasFailed, reload };
}
