import { HttpStatus } from '@nestjs/common';

import {
  CONTROL_CHARACTER_PATTERN,
  DRAFT_SCAN_CACHE_MAX_ENTRIES,
  DRAFT_SCAN_CACHE_TTL_MS,
  FILE_SCAN_FALLBACK_MIME_TYPE,
  FILE_SCAN_FILENAME_MAX,
  FILE_SCAN_MAX_BYTES,
  FILE_SCAN_MIME_TYPE_MAX,
  MEDIA_ESSENCE_PATTERN,
  MEDIA_PARAMETER_PATTERN,
} from '../constants/file-scan-client.constants';
import {
  BYTE_UPLOAD_ACTION_TYPES,
  UPLOAD_SCAN_DRAFT_MESSAGE_KEYS,
  UPLOAD_SCAN_ERROR_CODES,
  UPLOAD_SCAN_REFUSAL_MESSAGES,
} from '../constants/outbound-upload-scan.constants';
import { FileScanVerdict } from '../enums/file-scan-verdict.enum';
import { WorkspaceActionType } from '../enums/workspace-action-type.enum';
import { BusinessException } from '../errors/business.exception';
import type { ScanBytesInput } from '../types/file-scan-client.types';
import { CleanVerdictCache } from './clean-verdict-cache.utility';
import { scanBytesInternal } from './file-scan-client.utility';

const draftScanCache = new CleanVerdictCache(DRAFT_SCAN_CACHE_MAX_ENTRIES, DRAFT_SCAN_CACHE_TTL_MS);

/**
 * The ONE gate for bytes that leave for a provider under ClawAI's OAuth app (rule 69, owner order 2026-12-03):
 * the adapters call it right before the relay with the exact buffer they are about to send, and the draft
 * routes call it when a draft is created or edited. Only CLEAN lets the bytes go. A refused or unreadable
 * verdict, a file over the scan ceiling and an unreachable scanner all stop the upload; nothing is relayed.
 * An empty file has no bytes to scan and passes.
 */
export async function scanOutboundBytes(input: ScanBytesInput): Promise<FileScanVerdict> {
  // What is judged must be what is relayed: a type or name the relay would read differently is refused first,
  // whatever the body (an empty file still sends its header and its name).
  const declared = safeMediaType(input.mimeType);
  const filename = relayedFilename(input.filename);
  if (declared === null || filename === null) return FileScanVerdict.REJECTED;
  if (input.content.length === 0) return FileScanVerdict.CLEAN;
  if (input.content.length > FILE_SCAN_MAX_BYTES) return FileScanVerdict.REJECTED;
  return scanBytesInternal({
    filename,
    mimeType: declared === '' ? FILE_SCAN_FALLBACK_MIME_TYPE : declared,
    content: input.content,
  });
}

/** The refusal text for an adapter result, or null when the bytes may go. */
export function uploadRefusalMessage(verdict: FileScanVerdict): string | null {
  switch (verdict) {
    case FileScanVerdict.CLEAN:
      return null;
    case FileScanVerdict.REJECTED:
      return UPLOAD_SCAN_REFUSAL_MESSAGES.REJECTED;
    case FileScanVerdict.UNAVAILABLE:
      return UPLOAD_SCAN_REFUSAL_MESSAGES.UNAVAILABLE;
  }
}

/**
 * The bytes an upload action would relay, read the way its adapter reads them (same coercion, same decoding),
 * or null for any other action type.
 */
export function extractUploadBytes(
  actionType: string,
  payload: Record<string, unknown>,
): ScanBytesInput | null {
  if (!BYTE_UPLOAD_ACTION_TYPES.has(actionType)) return null;
  if (actionType === (WorkspaceActionType.UPLOAD_DRIVE as string)) {
    return {
      filename: stringField(payload, 'name'),
      mimeType: typeof payload['mimeType'] === 'string' ? payload['mimeType'] : 'text/plain',
      content: Buffer.from(
        typeof payload['content'] === 'string' ? payload['content'] : '',
        'utf8',
      ),
    };
  }
  return {
    filename: stringField(payload, 'fileName'),
    mimeType: stringField(payload, 'mimeType') || FILE_SCAN_FALLBACK_MIME_TYPE,
    content: Buffer.from(stringField(payload, 'contentBase64'), 'base64'),
  };
}

/**
 * Draft-time check: an upload draft whose bytes the scan refuses (or cannot judge) is not stored. The
 * execute-time scan in the adapters stays the authority; this only says no early, in the user's own request.
 */
export async function assertUploadDraftClean(
  actionType: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const input = extractUploadBytes(actionType, payload);
  if (input === null) return;
  const key = draftScanCache.keyOf(input.content, input.mimeType, input.filename);
  if (input.content.length > 0 && draftScanCache.isKnownClean(key)) return;
  const verdict = await scanOutboundBytes(input);
  if (verdict === FileScanVerdict.CLEAN) {
    if (input.content.length > 0) draftScanCache.remember(key);
    return;
  }
  throw verdict === FileScanVerdict.REJECTED
    ? new BusinessException(
        UPLOAD_SCAN_DRAFT_MESSAGE_KEYS.REJECTED,
        UPLOAD_SCAN_ERROR_CODES.REJECTED,
        HttpStatus.UNPROCESSABLE_ENTITY,
      )
    : new BusinessException(
        UPLOAD_SCAN_DRAFT_MESSAGE_KEYS.UNAVAILABLE,
        UPLOAD_SCAN_ERROR_CODES.UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
}

function stringField(payload: Record<string, unknown>, key: string): string {
  const entry = Object.entries(payload).find(([name]) => name === key);
  return String(entry?.[1] ?? '');
}

/** The media type to scan under, trimmed (empty when none was given), or null when the relay must not carry it. */
function safeMediaType(raw: string): string | null {
  if (CONTROL_CHARACTER_PATTERN.test(raw)) return null;
  const declared = raw.trim();
  if (declared === '') return '';
  if (declared.length > FILE_SCAN_MIME_TYPE_MAX) return null;
  const [essence = '', ...parameters] = declared.split(';');
  const wellFormed =
    MEDIA_ESSENCE_PATTERN.test(essence.trim()) &&
    parameters.every((parameter) => MEDIA_PARAMETER_PATTERN.test(parameter.trim()));
  return wellFormed ? declared : null;
}

/**
 * The name the provider will store the file under: the last NON-EMPTY segment of the relayed path (at most 255
 * characters). A name that ends in a separator or a dot segment, or has nothing in it, is refused: the relay
 * would read it as something else than the name that was judged.
 */
function relayedFilename(raw: string): string | null {
  const name = raw.trim();
  if (name === '' || /[/\\]$/.test(name)) return null;
  const last = name.split(/[/\\]/).reverse().find(Boolean);
  return last === undefined || last === '.' || last === '..'
    ? null
    : last.slice(0, FILE_SCAN_FILENAME_MAX);
}

/** Test seam: forget every remembered clean draft. */
export function resetDraftScanCache(): void {
  draftScanCache.clear();
}
