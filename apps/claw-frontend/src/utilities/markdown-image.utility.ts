import { API_BASE_URL } from '@/constants';

/**
 * The address a picture in answer text is loaded from when it is one of our own files, else null.
 * An answer can be steered by a page it read, so no other address is ever requested or linked.
 */
export function ownImageUrl(src: string | undefined): string | null {
  if (src === undefined) {
    return null;
  }
  if (src.startsWith('/api/')) {
    return `${API_BASE_URL.replace('/api/v1', '')}${src}`;
  }
  return src.startsWith(`${API_BASE_URL}/`) ? src : null;
}

/** The host an outside picture names, for its note; null when the address names none. */
export function outsideImageHost(src: string | undefined): string | null {
  return src !== undefined && URL.canParse(src) ? new URL(src).hostname || null : null;
}
