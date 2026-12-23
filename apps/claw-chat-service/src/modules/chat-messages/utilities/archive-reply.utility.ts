import { ArchiveResultCode } from '@claw/shared-types';

import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import {
  ARCHIVE_BAR_FILES_NOT_ALLOWED,
  ARCHIVE_BAR_PERMISSIONS_UNREAD,
  ARCHIVE_LATIN_HINTS,
  ARCHIVE_REPLIES,
  ARCHIVE_SECRET_MARK,
} from '../constants/archive-replies.constants';
import { ARCHIVE_MODEL, ARCHIVE_PROVIDER } from '../constants/archive-turn.constants';
import { UNREAD_LANGUAGE } from '../../file-turn/constants/spoken-languages.constants';
import type { LlmResponse } from '../types/execution.types';
import type {
  ArchivedFile,
  ArchiveOperationResponse,
  ArchiveTurnOutcome,
} from '../types/archive-turn.types';
import type { ArchiveReplyTemplates } from '../types/archive-reply.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';
import { maskPasswords } from './archive-password.utility';
import { linkReplyText } from './link-file-reply.utility';
import { detectConfirmationLocale } from './save-confirmation.utility';

/**
 * The whole answer to an archive request, written from file-service's result alone (ADR-312): a
 * file is named only when it exists, and no model can claim otherwise. The interface translates it
 * from `metadata.archiveResult`; this text, in the language the user wrote in, is what other
 * clients and later turns read.
 */
export function buildArchiveReply(
  result: ArchiveOperationResponse,
  sourceName: string,
  latencyMs: number,
  isRepacked = false,
  locale: ConfirmationLocale = 'en',
): NonNullable<ArchiveTurnOutcome['reply']> {
  // Said in words: a copy of a locked archive that opens for everybody is never handed over silently.
  const lostLock = isRepacked && result.sourceLocked && result.output?.encrypted === false;
  const templates = templatesOf(locale);
  const response: LlmResponse = {
    content: `${replyText(result, sourceName, locale)}${lostLock ? ` ${templates.noPasswordNote}` : ''}`,
    provider: ARCHIVE_PROVIDER,
    model: ARCHIVE_MODEL,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: Math.max(1, latencyMs),
    usedFallback: false,
  };
  const { output } = result;
  const handed = output === undefined ? [] : [output, ...(output.others ?? [])];
  return {
    response,
    metadata: {
      archiveResult: {
        code: result.code,
        ...(result.reasonCode === undefined ? {} : { reasonCode: result.reasonCode }),
        sourceName,
        ...(output === undefined ? {} : { outputName: namesOf(handed) }),
        encrypted: output?.encrypted ?? false,
        weakEncryption: output?.weakEncryption ?? false,
        lostLock,
        fileCount: result.fileCount,
        skippedCount: result.skippedCount,
        skipped: result.skipped,
      },
      ...(output === undefined ? {} : { deliveredFileIds: handed.map(({ fileId }) => fileId) }),
    },
  };
}

/**
 * The language an archive turn is answered in. The newest message of the user that has words of its
 * own decides: the language routing read in it, else its script and words. A message that is only a
 * password says nothing about the language, so the chat's earlier language is used; no password is
 * ever read as a word.
 */
export function archiveReplyLocale(
  messages: readonly ChatMessage[],
  passwords: readonly string[],
  language?: string,
): ConfirmationLocale {
  const users = messages.filter(({ role }) => role === MessageRole.USER).reverse();
  for (const [index, message] of users.entries()) {
    const words = maskPasswords(message.content, passwords).replaceAll(ARCHIVE_SECRET_MARK, ' ');
    if (/\p{L}{2,}/u.test(words)) {
      return localeOfWords(words, index === 0 ? language : undefined);
    }
  }
  return 'en';
}

function localeOfWords(words: string, language: string | undefined): ConfirmationLocale {
  const base = /^[a-z]{2,3}(?![a-z])/iu.exec(language ?? '')?.[0].toLowerCase();
  if (base !== undefined && base !== UNREAD_LANGUAGE) {
    // A language with no sentences here is answered in English, never in the nearest one by letters.
    return Object.hasOwn(ARCHIVE_REPLIES, base) ? (base as ConfirmationLocale) : 'en';
  }
  const detected = detectConfirmationLocale(words);
  return detected === 'en'
    ? (ARCHIVE_LATIN_HINTS.find(({ test }) => test.test(words))?.locale ?? 'en')
    : detected;
}

function namesOf(files: readonly ArchivedFile[]): string {
  return files.map(({ filename }) => filename).join(', ');
}

function fill(template: string, values: Readonly<Record<string, string>>): string {
  const given = new Map(Object.entries(values));
  return template.replaceAll(/\{(\w+)\}/gu, (whole, key: string) => given.get(key) ?? whole);
}

function replyText(
  result: ArchiveOperationResponse,
  source: string,
  locale: ConfirmationLocale,
): string {
  const templates = templatesOf(locale);
  const reason = result.reasonCode === undefined ? '' : ` (${result.reasonCode})`;
  const say = (code: ArchiveResultCode): string =>
    fill(Reflect.get(templates.results, code) as string, { source, reason });
  switch (result.code) {
    case ArchiveResultCode.DELIVERED:
      return deliveredText(result, source, locale);
    case ArchiveResultCode.NOTHING_TO_PACK:
      return `${say(result.code)}${skippedText(result, locale)}`;
    case ArchiveResultCode.FAILED:
      // The account's own state, said plainly: neither is "try again" for a user who may not use files.
      if (result.reasonCode === ARCHIVE_BAR_FILES_NOT_ALLOWED) {
        return linkReplyText('NOT_ALLOWED', locale);
      }
      return result.reasonCode === ARCHIVE_BAR_PERMISSIONS_UNREAD
        ? templates.permissionsUnread
        : say(result.code);
    default:
      return say(result.code);
  }
}

function deliveredText(
  result: ArchiveOperationResponse,
  source: string,
  locale: ConfirmationLocale,
): string {
  const templates = templatesOf(locale);
  const name = result.output?.filename ?? '';
  const others = result.output?.others ?? [];
  const files =
    result.fileCount === 1
      ? (templates.fileOne ?? '')
      : fill(templates.fileMany ?? '', { count: String(result.fileCount) });
  const values = { source, files, count: String(result.fileCount) };
  if (result.output !== undefined && others.length > 0) {
    const names = namesOf([result.output, ...others]);
    const text = fill(templates.deliveredMany ?? templates.results.DELIVERED, { ...values, names });
    return `${text}${skippedText(result, locale)}`;
  }
  const isArchiveOfFiles = /\.(?:zip|7z)$/iu.test(name);
  const template =
    (isArchiveOfFiles ? templates.deliveredArchive : templates.deliveredFile) ??
    templates.results.DELIVERED;
  const made = fill(template, { ...values, names: name });
  return `${made}${protectionText(result, locale)}${skippedText(result, locale)}`;
}

function protectionText(result: ArchiveOperationResponse, locale: ConfirmationLocale): string {
  if (result.output?.encrypted !== true) {
    return '';
  }
  const templates = templatesOf(locale);
  return ` ${result.output.weakEncryption === true ? templates.weakEncryptionNote : templates.encryptedNote}`;
}

function skippedText(result: ArchiveOperationResponse, locale: ConfirmationLocale): string {
  if (result.skippedCount === 0) {
    return '';
  }
  const names = result.skipped.map((entry) => entry.path).join(', ');
  const note = fill(templatesOf(locale).skippedNote, { count: String(result.skippedCount) });
  return ` ${note}${names === '' ? '' : ` — ${names}`}.`;
}

function templatesOf(locale: ConfirmationLocale): ArchiveReplyTemplates {
  return Reflect.get(ARCHIVE_REPLIES, locale) as ArchiveReplyTemplates;
}
