import { FILE_SEND_ERROR_CODES } from '@/constants/file-studio.constants';
import { FileSendChannel } from '@/enums/file-send-channel.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type { FileSendRequest } from '@/types/file-studio.types';
import type { TranslateFunction } from '@/types/i18n.types';

import { filledText } from './file-reason.utility';
import { textOf, valueOf } from './unknown-record.utility';

/** "Email me this file" / "save it to my Drive", from `metadata.fileSend`, or null. */
export function readFileSend(metadata: Record<string, unknown> | null): FileSendRequest | null {
  const value = metadata?.['fileSend'];
  const channel = Object.values(FileSendChannel).find(
    (known) => known === valueOf(value, 'channel'),
  );
  const fileId = textOf(value, 'fileId');
  const connectorId = textOf(value, 'connectorId');
  const filename = textOf(value, 'filename');
  if (channel === undefined || fileId === '') {
    return null;
  }
  return {
    fileId,
    channel,
    ...(filename === '' ? {} : { filename }),
    ...(connectorId === '' ? {} : { connectorId }),
  };
}

/**
 * The sentence for a refused or failed send. `fallback` is used when the answer carried no known code (a lost
 * connection, a gateway error): after the final click that must be DELIVERY_UNCERTAIN, or the user sends twice.
 */
export function fileSendErrorText(
  error: unknown,
  fallback: 'STORAGE_FAILED' | 'DELIVERY_UNCERTAIN',
  t: TranslateFunction,
): string {
  const { code, limit } = error instanceof ApiClientError ? error : {};
  const known = code !== undefined && FILE_SEND_ERROR_CODES.has(code) ? code : fallback;
  return (
    filledText(`chat.fileCard.send.errors.${known}`, limit === undefined ? {} : { limit }, t) ??
    t('chat.fileCard.errors.LIMIT_EXCEEDED')
  );
}

/** A link from the server is opened only when it is a web address. */
export function safeWebLink(url: string | null): string | null {
  return url !== null && URL.canParse(url) && new URL(url).protocol === 'https:' ? url : null;
}
