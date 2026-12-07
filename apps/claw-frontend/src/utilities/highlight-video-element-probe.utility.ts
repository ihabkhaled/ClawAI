import { HIGHLIGHT_PREFLIGHT_VIDEO_TIMEOUT_MS } from '@/constants/highlight-upload.constants';
import type { HighlightMediaFacts } from '@/types/highlight-upload.types';
import { toSafePreviewBlob } from '@/utilities/safe-preview-blob.utility';

/**
 * The browser's own answer, from `<video preload=metadata>` on an object URL (the file is not loaded
 * into memory). It waits a bounded time, always revokes the URL, and never says "no video": a codec
 * the browser cannot decode also reports no picture.
 */
export function probeHighlightWithVideoElement(file: Blob): Promise<HighlightMediaFacts> {
  const unknown: HighlightMediaFacts = {
    durationMs: null,
    width: null,
    height: null,
    hasVideo: null,
  };
  let url: string;
  try {
    // Retyped like every blob URL in the app, so nothing but media can ever be opened from it.
    url = URL.createObjectURL(toSafePreviewBlob(file));
  } catch {
    return Promise.resolve(unknown);
  }
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let timer = 0;
    const finish = (facts: HighlightMediaFacts): void => {
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute('src');
      URL.revokeObjectURL(url);
      resolve(facts);
    };
    timer = window.setTimeout(() => finish(unknown), HIGHLIGHT_PREFLIGHT_VIDEO_TIMEOUT_MS);
    video.onloadedmetadata = () => {
      const seconds = video.duration;
      finish({
        durationMs: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null,
        width: video.videoWidth > 0 ? video.videoWidth : null,
        height: video.videoHeight > 0 ? video.videoHeight : null,
        hasVideo: video.videoWidth > 0 ? true : null,
      });
    };
    video.onerror = () => finish(unknown);
    video.preload = 'metadata';
    video.muted = true;
    video.src = url;
  });
}
