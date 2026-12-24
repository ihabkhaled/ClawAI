import { BoundedProcessError } from '../../../common/utilities/process.utility';
import { MediaLinkError } from '../../media-links/errors/media-link.error';
import {
  PLATFORM_MEDIA_FROM_MEDIA_LINK,
  PLATFORM_MEDIA_LARGEST_FILE_MB,
} from '../constants/platform-media.constants';
import { PlatformMediaRefusal } from '../enums/platform-media-refusal.enum';
import { PlatformMediaError } from '../errors/platform-media.error';

/**
 * Anything thrown, as one refusal; an unknown error is UNAVAILABLE. Its text never leaves. A limit
 * the shared download path refused at gets its number here: that path carries none.
 */
export function platformMediaErrorOf(error: unknown, maxSeconds: number): PlatformMediaError {
  if (error instanceof PlatformMediaError) return error;
  if (error instanceof MediaLinkError) {
    const code = PLATFORM_MEDIA_FROM_MEDIA_LINK[error.code];
    if (code === PlatformMediaRefusal.TOO_LONG) return new PlatformMediaError(code, maxSeconds);
    if (code === PlatformMediaRefusal.TOO_LARGE) {
      return new PlatformMediaError(code, PLATFORM_MEDIA_LARGEST_FILE_MB);
    }
    return new PlatformMediaError(code);
  }
  const timedOut =
    (error instanceof BoundedProcessError &&
      (error.code === 'PROCESS_TIMEOUT' || error.code === 'PROCESS_ABORTED')) ||
    (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'));
  return new PlatformMediaError(
    timedOut ? PlatformMediaRefusal.TIMEOUT : PlatformMediaRefusal.UNAVAILABLE,
  );
}
