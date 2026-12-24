import type { ChatMessage } from '../../../generated/prisma';
import { ARCHIVE_PASSWORD_REDACTION } from '../../chat-messages/constants/archive-turn.constants';
import type { LlmResponse } from '../../chat-messages/types/execution.types';
import type { FileRenderBody } from '../../chat-messages/types/file-render.types';
import { stripWriterReasoning } from '../../chat-messages/utilities/file-writer.utility';
import {
  DATA_WRITER_PROMPT,
  MARKDOWN_WRITER_PROMPT,
  PROJECT_WRITER_DELETE,
  PROJECT_WRITER_PROMPT,
  SPEC_WRITER_BASE_PROMPT,
  SPEC_WRITER_SHAPES,
  VISUAL_TABLE_PROMPT,
} from '../constants/writer-prompts.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import type { FileWork } from '../types/file-work.types';
import { latestUserMessage } from './file-candidates.utility';

/** True when a program reads what the writer hands over, so it has to be one JSON value. */
export function writesJson(work: FileWork): boolean {
  return (
    work.convertTo !== undefined ||
    work.kind === FileGenerationKind.VISUAL ||
    (work.kind === FileGenerationKind.NICHE && work.contentFormat === 'json')
  );
}

/** The writer's system prompt for this file. `document` is the prompt of an ordinary document. */
export function writerBrief(work: FileWork, document: string, today: Date): string {
  const parts = [shapeOf(work, document, today)];
  if (work.kind === FileGenerationKind.VISUAL && work.sourceFileId !== undefined) {
    parts.push(VISUAL_TABLE_PROMPT);
  }
  if (work.instruction !== undefined) {
    parts.push(work.instruction);
  }
  // Said here too: a request finished by a one-word answer is not in the last message.
  parts.push(`The whole request, as data: ${JSON.stringify(work.request)}`);
  return parts.join('\n\n');
}

function shapeOf(work: FileWork, document: string, today: Date): string {
  if (work.convertTo !== undefined) {
    return `${document} ${DATA_WRITER_PROMPT.replace('{TARGET}', work.convertTo.toUpperCase())}`;
  }
  if (work.kind === FileGenerationKind.PROJECT) {
    const editing = work.sourceFileId === undefined ? '' : PROJECT_WRITER_DELETE;
    return PROJECT_WRITER_PROMPT.replace('{DELETE}', editing);
  }
  const shape = SPEC_WRITER_SHAPES.get(
    work.kind === FileGenerationKind.VISUAL ? 'png' : work.format.toLowerCase(),
  );
  if (writesJson(work) && shape !== undefined) {
    const base = SPEC_WRITER_BASE_PROMPT.replace('{FORMAT}', work.format);
    return `${base} The shape: ${shape.replace('{TODAY}', today.toISOString().slice(0, 10))}`;
  }
  return work.kind === FileGenerationKind.NICHE
    ? `${document} ${MARKDOWN_WRITER_PROMPT}`
    : document;
}

/**
 * The chat as the writer reads it. History hides whatever could be a password; the request itself has
 * been read more closely, so what the user wants printed stands there and a file's password does not.
 */
export function writerMessages(messages: ChatMessage[], work: FileWork | undefined): ChatMessage[] {
  const latest = latestUserMessage(messages);
  return work === undefined || latest?.content.includes(ARCHIVE_PASSWORD_REDACTION) !== true
    ? messages
    : messages.map((message) =>
        message === latest ? { ...message, content: work.request } : message,
      );
}

/** What the renderer has to know besides the text. */
export function renderPartsOf(work: FileWork): Partial<FileRenderBody> {
  const { kind, contentFormat, sourceFileId, filename } = work;
  return {
    kind,
    ...(contentFormat === undefined ? {} : { contentFormat }),
    ...(sourceFileId === undefined ? {} : { sourceFileId }),
    ...(filename === undefined ? {} : { filename }),
  };
}

/** The JSON value in an answer, without a fence or words around it; null when there is none. */
export function jsonIn(answer: string): string | null {
  const start = answer.search(/[[{]/u);
  const end = Math.max(answer.lastIndexOf('}'), answer.lastIndexOf(']'));
  if (start === -1 || end < start) {
    return null;
  }
  const value = answer.slice(start, end + 1);
  try {
    JSON.parse(value);
    return value;
  } catch {
    return null;
  }
}

/** The payload of a QR code, when that is what the drawing is. */
export function qrText(spec: string): string | null {
  const value: unknown = JSON.parse(spec);
  const type: unknown =
    typeof value === 'object' && value !== null ? Reflect.get(value, 'type') : '';
  const text: unknown = type === 'qr' ? Reflect.get(value as object, 'text') : undefined;
  return typeof text === 'string' && text.trim() !== '' ? text : null;
}

/** True when a finished answer that a program reads holds no JSON value. */
export function isUnreadableJson(answer: LlmResponse): boolean {
  return (
    answer.finishReason !== 'cancelled' && jsonIn(stripWriterReasoning(answer.content)) === null
  );
}
