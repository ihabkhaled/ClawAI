import { LIVE_JPEG_SIGNATURE, LIVE_PNG_SIGNATURE } from '../constants/file-scan.constants';
import type { LiveImageKind } from '../types/file-scan.types';

/** The picture type the first bytes claim (never a name or a header); null for anything else. */
export function liveImageSniff(bytes: Buffer): LiveImageKind | null {
  const head = bytes.toString('latin1', 0, 12);
  if (head.startsWith(LIVE_JPEG_SIGNATURE)) return { mimeType: 'image/jpeg', extension: 'jpg' };
  if (head.startsWith(LIVE_PNG_SIGNATURE)) return { mimeType: 'image/png', extension: 'png' };
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) {
    return { mimeType: 'image/gif', extension: 'gif' };
  }
  const webp = head.startsWith('RIFF') && head.slice(8) === 'WEBP';
  return webp ? { mimeType: 'image/webp', extension: 'webp' } : null;
}
