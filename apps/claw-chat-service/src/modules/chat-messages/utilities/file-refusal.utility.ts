import { FILE_GENERATION_PROVIDER } from '../../../common/constants';
import { fileTurnText } from '../../file-turn/utilities/file-turn-reply.utility';
import type { LlmResponse } from '../types/execution.types';
import type { LinkReplyKey, WriterFormatDecision } from '../types/link-file-turn.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';
import { linkReplyLocale, linkReplyText } from './link-file-reply.utility';

/** A reply that claims no file, in the user's language. */
export function fileRefusalReply(
  prompt: string,
  key: LinkReplyKey,
  values: Record<string, string>,
  startTime: number,
  usedFallback: boolean,
): LlmResponse {
  return {
    content: linkReplyText(key, linkReplyLocale(undefined, prompt), values),
    provider: FILE_GENERATION_PROVIDER,
    model: 'auto',
    latencyMs: Date.now() - startTime,
    finishReason: 'stop',
    usedFallback,
  };
}

/** Stopped by the user before there was a file. */
export function cancelledFileReply(
  startTime: number,
  usedFallback: boolean,
  locale: ConfirmationLocale,
): LlmResponse {
  return {
    content: fileTurnText('stopped', locale),
    provider: FILE_GENERATION_PROVIDER,
    model: 'auto',
    latencyMs: Date.now() - startTime,
    finishReason: 'cancelled',
    usedFallback,
  };
}

/** Says so when the file is .txt for any reason other than the user asking for one. */
export function formatNote(prompt: string, decision: WriterFormatDecision): string {
  if (decision.refused || decision.note === undefined) {
    return '';
  }
  const locale = linkReplyLocale(undefined, prompt);
  return ` ${linkReplyText(decision.note, locale, { format: decision.named ?? '' })}`;
}
