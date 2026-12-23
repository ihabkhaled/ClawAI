import {
  FILE_REPLY_METADATA_KEYS,
  FILE_WRITING_PLACEHOLDER,
  RIGHT_TO_LEFT_MARK,
} from '@/constants/file-card.constants';
import { TextDirection } from '@/enums/text-direction.enum';

import { displayFileName } from './file-card.utility';
import { resolvePlainTextDirection } from './text-direction.utility';

/**
 * What a file reply says beside its card (which file was used, what was left out, a question), or null when the
 * message is not one. It holds file names other people chose, so it is shown as plain text: as Markdown a name could
 * become a link or lose its underscores. In a right-to-left sentence a mark after each comma keeps "a.pdf, b.pdf"
 * two names in reading order; without it they join into one left-to-right run.
 */
export function readFileReplyText(
  metadata: Record<string, unknown> | null,
  content: string,
): string | null {
  const isFileReply =
    metadata?.['type'] === 'file_generation' ||
    FILE_REPLY_METADATA_KEYS.some((key) => metadata?.[key] !== undefined);
  const text = displayFileName(content).replace(FILE_WRITING_PLACEHOLDER, '').trim();
  if (!isFileReply || text === '') {
    return null;
  }
  return resolvePlainTextDirection(text) === TextDirection.RTL
    ? text.replaceAll(', ', `, ${RIGHT_TO_LEFT_MARK}`)
    : text;
}
