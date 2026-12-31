import { useCallback, useState } from 'react';

import { useFileThumbnailBlob } from '@/hooks/files/use-file-thumbnail-blob';
import { useTranslation } from '@/lib/i18n';
import type { PictureCardProps, UsePictureCardReturn } from '@/types/answer-pictures.types';
import { pictureFilename, pictureSite } from '@/utilities/answer-pictures.utility';
import { safeCitationUrl } from '@/utilities/message-citation.utility';

/** One card. Its bytes come from our own file route with the session, never from the other website. */
export function usePictureCard({ picture }: PictureCardProps): UsePictureCardReturn {
  const { t } = useTranslation();
  const { blobUrl, isError } = useFileThumbnailBlob(picture.fileId, true);
  const [hasDecodeError, setHasDecodeError] = useState(false);
  const handleImageError = useCallback((): void => {
    setHasDecodeError(true);
  }, []);
  const site = pictureSite(picture.url);
  return {
    t,
    blobUrl,
    isUnavailable: isError || hasDecodeError,
    pageUrl: safeCitationUrl(picture.url),
    site,
    filename: pictureFilename(picture.title, site),
    handleImageError,
  };
}
