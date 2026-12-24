import { useEffect, useState } from 'react';

import {
  VIDEO_POSTER_JPEG_QUALITY,
  VIDEO_POSTER_POSITION_FRACTION,
} from '@/constants/video-project.constants';
import { captureVideoFrame } from '@/utilities/video-poster.utility';

/**
 * A still from inside a loaded video, to show before Play. It is read in a detached element, so the
 * player on screen still starts at the beginning. Null while unknown, or when the browser cannot draw it.
 */
export function useVideoPosterFrame(src: string | null): string | null {
  const [poster, setPoster] = useState<{ src: string; url: string } | null>(null);

  useEffect(() => {
    if (src === null) {
      return;
    }
    const video = document.createElement('video');
    const onMetadata = (): void => {
      video.currentTime = Number.isFinite(video.duration)
        ? video.duration * VIDEO_POSTER_POSITION_FRACTION
        : 0;
    };
    const onSeeked = (): void => {
      const url = captureVideoFrame(video, VIDEO_POSTER_JPEG_QUALITY);
      if (url !== null) {
        setPoster({ src, url });
      }
    };
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.addEventListener('loadedmetadata', onMetadata);
    video.addEventListener('seeked', onSeeked);
    video.src = src;
    return () => {
      video.removeEventListener('loadedmetadata', onMetadata);
      video.removeEventListener('seeked', onSeeked);
      video.removeAttribute('src');
    };
  }, [src]);

  return poster !== null && poster.src === src ? poster.url : null;
}
