import { ArchiveResultCode } from '@claw/shared-types';

import { ARCHIVE_MODEL, ARCHIVE_PROVIDER } from '../constants/archive-turn.constants';
import type { LlmResponse } from '../types/execution.types';
import type { ArchiveOperationResponse, ArchiveTurnOutcome } from '../types/archive-turn.types';

/**
 * The whole answer to an archive request, written from file-service's result alone (ADR-312): a
 * file is named only when it exists, and no model can claim otherwise. The interface translates it
 * from `metadata.archiveResult`; this English text is what other clients and later turns read.
 */
export function buildArchiveReply(
  result: ArchiveOperationResponse,
  sourceName: string,
  latencyMs: number,
): NonNullable<ArchiveTurnOutcome['reply']> {
  const response: LlmResponse = {
    content: replyText(result, sourceName),
    provider: ARCHIVE_PROVIDER,
    model: ARCHIVE_MODEL,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: Math.max(1, latencyMs),
    usedFallback: false,
  };
  const { output } = result;
  return {
    response,
    metadata: {
      archiveResult: {
        code: result.code,
        ...(result.reasonCode === undefined ? {} : { reasonCode: result.reasonCode }),
        sourceName,
        ...(output === undefined ? {} : { outputName: output.filename }),
        encrypted: output?.encrypted ?? false,
        weakEncryption: output?.weakEncryption ?? false,
        fileCount: result.fileCount,
        skippedCount: result.skippedCount,
        skipped: result.skipped,
      },
      ...(output === undefined ? {} : { deliveredFileIds: [output.fileId] }),
    },
  };
}

function replyText(result: ArchiveOperationResponse, source: string): string {
  const reason = result.reasonCode === undefined ? '' : ` (${result.reasonCode})`;
  switch (result.code) {
    case ArchiveResultCode.DELIVERED:
      return deliveredText(result, source);
    case ArchiveResultCode.UNLOCKED:
      return `${source} is open.`;
    case ArchiveResultCode.PASSWORD_REQUIRED:
      return `${source} is password-protected. Send me its password and I will open it. No file was made yet.`;
    case ArchiveResultCode.WRONG_PASSWORD:
      return `That password does not open ${source}. Check it and send it again. No file was made.`;
    case ArchiveResultCode.NEW_PASSWORD_NEEDED:
      return 'Which password should the new archive have? Send it and I will make the file. No file was made yet.';
    case ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED:
      return 'A ZIP password can use only English letters, digits and symbols, up to 99 characters. Send another one, or ask for a 7z, which takes any characters. No file was made.';
    case ArchiveResultCode.STILL_PROCESSING:
      return `${source} is still being scanned and unpacked. Ask again in a moment. No file was made yet.`;
    case ArchiveResultCode.TOO_LARGE:
      return `The files in ${source} are too large to pack into one new archive. No file was made.`;
    case ArchiveResultCode.TOO_MANY_FILES:
      return `${source} holds too many files to pack into one new archive. No file was made.`;
    case ArchiveResultCode.NOTHING_TO_PACK:
      return `No file in ${source} could be taken out safely, so there is nothing to send.${skippedText(result)}`;
    case ArchiveResultCode.SCANNER_UNAVAILABLE:
      return `The virus scanner is not available, so ${source} was not opened. No file was made. Try again shortly.`;
    case ArchiveResultCode.REFUSED:
      return `${source} was refused by the safety checks${reason}. No file was made.`;
    case ArchiveResultCode.OUTPUT_FORMAT_UNSUPPORTED:
      return 'I can create only ZIP or 7z files, not RAR or any other format. Should I make a 7z or a ZIP? No file was made.';
    case ArchiveResultCode.FAILED:
      return `Working on ${source} failed${reason}. No file was made. Try again.`;
  }
}

function deliveredText(result: ArchiveOperationResponse, source: string): string {
  const name = result.output?.filename ?? '';
  const files = result.fileCount === 1 ? '1 file' : `${String(result.fileCount)} files`;
  const isArchiveOfFiles = /\.(?:zip|7z)$/iu.test(name);
  const made = isArchiveOfFiles
    ? `Here is ${name}: ${files} from ${source}, copied byte for byte.`
    : `Here is ${name}, taken from ${source} byte for byte.`;
  return `${made}${protectionText(result)}${skippedText(result)}`;
}

function protectionText(result: ArchiveOperationResponse): string {
  if (result.output?.encrypted !== true) {
    return '';
  }
  return result.output.weakEncryption === true
    ? ' It is protected with classic ZipCrypto so Windows Explorer can open it. This protection is weak and can be broken; ask for AES-256 for anything sensitive.'
    : ' It is protected with AES-256 using your password; open it with 7-Zip or WinRAR, because the built-in Windows unzip cannot.';
}

function skippedText(result: ArchiveOperationResponse): string {
  if (result.skippedCount === 0) {
    return '';
  }
  const names = result.skipped.map((entry) => entry.path).join(', ');
  return ` Left out (unsafe, too large or unreadable): ${String(result.skippedCount)}${names === '' ? '' : ` — ${names}`}.`;
}
