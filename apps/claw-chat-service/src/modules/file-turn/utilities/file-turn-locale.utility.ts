import { resolveFileFormat } from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { SPOKEN_LANGUAGES, UNREAD_LANGUAGE } from '../constants/spoken-languages.constants';
import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import { linkReplyLocale } from '../../chat-messages/utilities/link-file-reply.utility';
import { instructionOf } from '../../chat-messages/utilities/link-file-planner.utility';
import { detectConfirmationLocale } from '../../chat-messages/utilities/save-confirmation.utility';

/** "png", ".pdf", "2" and a bare link say nothing about the language they were typed in. */
function hasOwnLanguage(content: string): boolean {
  return instructionOf(content)
    .split(/[\s,.،!?？؟]+/u)
    .some((word) => /\p{L}{2,}/u.test(word) && resolveFileFormat(word) === null);
}

/** `pt-BR` as `pt`, a spoken kind as the language it is written in. Undefined when unread. */
function baseLanguage(tag: string | undefined): string | undefined {
  const base = /^[a-z]{2,3}(?![a-z])/iu.exec(tag ?? '')?.[0].toLowerCase();
  return base === undefined || base === UNREAD_LANGUAGE
    ? undefined
    : (SPOKEN_LANGUAGES.get(base) ?? base);
}

function isReplyLocale(tag: string): boolean {
  return Object.hasOwn(FILE_TURN_REPLIES, tag);
}

/**
 * The language the platform answers in: the one routing read, else the message's own. A message that
 * is only a file type is answered in the language the chat is held in.
 */
export function fileTurnLocale(
  language: string | undefined,
  latest: ChatMessage,
  messages: readonly ChatMessage[],
): ConfirmationLocale {
  const read = baseLanguage(language);
  if (hasOwnLanguage(latest.content)) {
    // Read as a language there are no sentences for: English, never the nearest one by its letters.
    return read === undefined || isReplyLocale(read) ? linkReplyLocale(read, latest.content) : 'en';
  }
  const spoken = [...messages]
    .reverse()
    .find((message) => message.role === MessageRole.USER && hasOwnLanguage(message.content));
  return spoken === undefined
    ? linkReplyLocale(read, latest.content)
    : detectConfirmationLocale(spoken.content);
}
