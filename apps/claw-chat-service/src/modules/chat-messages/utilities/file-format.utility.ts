import {
  DATA_FILE_FORMATS,
  DEFAULT_FILE_FORMAT,
  FILE_FAILED_TOO_OFTEN_TEXT,
  FILE_FORMAT_KEYWORDS,
  FILE_FORMAT_TARGET_PREFIX,
  FILE_LIMIT_FALLBACK_TEXT,
  FILE_WRITER_BASE_PROMPT,
  FILE_WRITER_FORMAT_INSTRUCTIONS,
  FILE_WRITER_NAMING_INSTRUCTION,
  NAMED_FILE_FORMATS,
  WHOLE_CODE_FENCE,
} from '../constants/file-writer.constants';
import { FILE_TASK_LIMIT_REPLIES } from '../constants/file-limit-replies.constants';
import { FILE_GENERATION_PROVIDER } from '../../../common/constants';
import { FAILURE_CAP_WINDOW } from '../../file-turn/constants/file-turn.constants';
import { MemoryRecordType } from '../../../common/enums';
import type { MemoryRecordResponse } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { FileFeature } from '../types/file-render.types';
import type { FormatMention } from '../types/file-writer.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';

/**
 * The file format a request asks for (F3b, ADR-108), by whole words.
 *
 * It used to test substrings in a fixed order, so "password" made a Word file,
 * and "spreadsheet", "slides" and "zip" all made a .txt. When several formats
 * are named, the one after "as", "to", "into" or "in" wins ("turn this CSV
 * into a spreadsheet"). Otherwise the first named does.
 */
export function detectRequestedFileFormat(prompt: string): string {
  const mentions: FormatMention[] = [];
  for (const [format, pattern] of FILE_FORMAT_KEYWORDS) {
    for (const match of prompt.matchAll(pattern)) {
      const before = prompt
        .slice(Math.max(0, match.index - 12), match.index)
        .replaceAll(/\s+/gu, ' ');
      mentions.push({
        format,
        index: match.index,
        targeted: FILE_FORMAT_TARGET_PREFIX.test(before),
      });
    }
  }
  const targeted = mentions.filter((mention) => mention.targeted);
  const pool = targeted.length > 0 ? targeted : mentions;
  const chosen = pool.reduce<FormatMention | null>(
    (first, mention) => (first === null || mention.index < first.index ? mention : first),
    null,
  );
  return chosen?.format ?? DEFAULT_FILE_FORMAT;
}

/** The file writer's system prompt for a format. */
export function fileWriterSystemPrompt(format: string): string {
  const instruction =
    (Reflect.get(FILE_WRITER_FORMAT_INSTRUCTIONS, format) as string | undefined) ??
    (Reflect.get(FILE_WRITER_FORMAT_INSTRUCTIONS, DEFAULT_FILE_FORMAT) as string | undefined) ??
    '';
  const naming = NAMED_FILE_FORMATS.includes(format) ? ` ${FILE_WRITER_NAMING_INSTRUCTION}` : '';
  return `${FILE_WRITER_BASE_PROMPT.replace('{FORMAT}', format)}${naming} ${instruction}`;
}

/**
 * The content inside a fence when the whole answer is one fenced block, as
 * models often wrap a file. The old check matched the first fence anywhere in
 * the answer and threw away everything around it, so a document containing
 * a code sample became just that sample. A zip keeps its fences: they are the
 * files.
 */
/**
 * The memories a file writer sees. A data file (CSV, JSON) drops standing
 * INSTRUCTION memories: they are about chat replies, and a sign-off or marker
 * written after a table or a JSON value breaks the file. Facts and
 * preferences stay, so "my team is Ana and Bo" can still fill an owner column.
 */
export function fileWriterMemories(
  memories: readonly MemoryRecordResponse[],
  format: string,
): MemoryRecordResponse[] {
  return DATA_FILE_FORMATS.includes(format)
    ? memories.filter((memory) => memory.type !== MemoryRecordType.INSTRUCTION)
    : [...memories];
}

export function unwrapWholeCodeFence(content: string, format: string): string {
  if (format === 'ZIP') {
    return content;
  }
  const match = WHOLE_CODE_FENCE.exec(content.trim());
  const inner = match?.[1];
  return inner === undefined || inner.includes('\n```') ? content : inner.trim();
}

function limitText(isTransform: boolean, locale: ConfirmationLocale): string {
  return isTransform
    ? (Reflect.get(FILE_TASK_LIMIT_REPLIES, locale) as string)
    : FILE_LIMIT_FALLBACK_TEXT;
}

/**
 * The reply when the plan's allowance of file work is used (ADR-110). The chat shows a translated
 * notice from `fileLimit`; `content` is the fallback for anything that reads the message text.
 * `feature` says which allowance it was: the files a model writes (the default) or file work done
 * without one, which is counted apart and must not be called "AI-written".
 */
export function fileLimitResponse(
  refusal: { used: number; limit: number; window: string | null },
  startTime: number,
  usedFallback: boolean,
  feature: FileFeature = 'FILE_GENERATION',
  locale: ConfirmationLocale = 'en',
): LlmResponse {
  const isTransform = feature === 'FILE_TRANSFORM';
  const text =
    refusal.window === FAILURE_CAP_WINDOW
      ? FILE_FAILED_TOO_OFTEN_TEXT
      : limitText(isTransform, locale);
  return {
    content: text.replace('{used}', String(refusal.used)).replace('{limit}', String(refusal.limit)),
    provider: FILE_GENERATION_PROVIDER,
    model: 'auto',
    latencyMs: Date.now() - startTime,
    finishReason: 'stop',
    usedFallback,
    fileLimit: {
      used: refusal.used,
      limit: refusal.limit,
      window: refusal.window,
      ...(isTransform ? { feature } : {}),
    },
  };
}
