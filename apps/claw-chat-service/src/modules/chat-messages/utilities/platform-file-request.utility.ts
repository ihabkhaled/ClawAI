import { resolveFileFormat } from '@claw/shared-types';

import { spokenFormatOf } from '../../file-turn/utilities/answer-words.utility';
import { answerText } from '../../file-turn/utilities/answer-text.utility';
import { isPlatformLink } from '../../file-turn/utilities/file-candidates.utility';
import { PLATFORM_FILE_ORDER_WORDS } from '../constants/link-file.constants';

/**
 * "mp3 <video link>": the file behind the link is wanted, and the file step fetches it. Reading the
 * pages of the platform first answered nothing and took 56 seconds (live site, 2026-12-23).
 */
export function wantsFileOfPlatformLink(message: string, urls: readonly string[]): boolean {
  if (urls.length === 0 || !urls.every((url) => isPlatformLink(url))) {
    return false;
  }
  const said = urls.reduce((text, url) => text.replaceAll(url, ' '), message);
  const words = answerText(said)
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => word !== '');
  return (
    words.length <= PLATFORM_FILE_ORDER_WORDS &&
    words.some((word) => (spokenFormatOf(word) ?? resolveFileFormat(word)) !== null)
  );
}
