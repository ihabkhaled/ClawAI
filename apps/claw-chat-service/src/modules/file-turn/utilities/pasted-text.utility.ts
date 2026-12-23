import { FileFormat } from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { ARCHIVE_PROVIDER } from '../../chat-messages/constants/archive-turn.constants';
import {
  DELIVERED_FILE_IDS_METADATA_KEY,
  LINK_FILE_METADATA_KEY,
} from '../../chat-messages/constants/link-file.constants';
import { FILE_TURN_METADATA_KEY } from '../constants/file-turn.constants';
import { metadataValue } from './file-candidates.utility';

/** Everything up to the last real answer, newest first: a file notice is not content. */
function fromLastAnswer(messages: readonly ChatMessage[], latest: ChatMessage): ChatMessage[] {
  const before = messages.slice(0, Math.max(0, messages.lastIndexOf(latest))).reverse();
  const at = before.findIndex(
    (message) =>
      message.role === MessageRole.ASSISTANT &&
      message.content.trim() !== '' &&
      metadataValue(message, FILE_TURN_METADATA_KEY) === undefined &&
      metadataValue(message, DELIVERED_FILE_IDS_METADATA_KEY) === undefined &&
      metadataValue(message, 'generationId') === undefined &&
      metadataValue(message, LINK_FILE_METADATA_KEY) === undefined &&
      message.provider !== ARCHIVE_PROVIDER,
  );
  return at === -1 ? [] : before.slice(at);
}

/** The words of the last real answer. */
export function lastAnswerText(messages: readonly ChatMessage[], latest: ChatMessage): string {
  return fromLastAnswer(messages, latest)[0]?.content ?? '';
}

/** What the user had asked when it was given. */
export function lastAnswerRequest(messages: readonly ChatMessage[], latest: ChatMessage): string {
  const asked = fromLastAnswer(messages, latest).find(({ role }) => role === MessageRole.USER);
  return asked?.content.trim() ?? '';
}

/** True when a line rules off a table's header: only bars, dashes and colons. */
export function hasTable(text: string): boolean {
  return text.split('\n').some((line) => {
    const rule = line.trim();
    return rule.includes('|') && rule.includes('--') && /^[|:\-\s]+$/u.test(rule);
  });
}

/** JSON, or lines that all have the same separators: data, not prose. Null for anything else. */
export function pastedDataFormat(text: string): FileFormat | null {
  const trimmed = text.trim();
  if (/^[[{]/u.test(trimmed)) {
    try {
      JSON.parse(trimmed);
      return FileFormat.JSON;
    } catch {
      return null;
    }
  }
  const lines = trimmed.split('\n').filter((line) => line.trim() !== '');
  if (lines.length < 2) {
    return null;
  }
  const even = (separator: string): boolean => {
    const counts = new Set(lines.map((line) => line.split(separator).length));
    return counts.size === 1 && !counts.has(1);
  };
  if (even('\t')) {
    return FileFormat.TSV;
  }
  return even(',') ? FileFormat.CSV : null;
}
