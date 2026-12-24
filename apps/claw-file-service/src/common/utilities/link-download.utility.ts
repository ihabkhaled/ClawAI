import { PinnedEgressError, PinnedEgressErrorCode, pinnedFetch } from '@claw/shared-utilities';
import { LinkFileResultCode } from '@claw/shared-types';

import {
  LINK_DISPOSITION_NAME,
  LINK_FILE_USER_AGENT,
} from '../../modules/files/constants/link-file.constants';
import type { LinkDownload, LinkDownloadOptions } from '../../modules/files/types/link-file.types';

/**
 * The bytes behind a link a user wrote (ADR-315). The connection goes through the shared pinned
 * egress, so a private, internal or metadata address is refused on the first hop and on every
 * redirect, and the body is read no further than the cap. Never throws; the URL is never logged.
 */
export async function downloadLink(
  url: string,
  options: LinkDownloadOptions,
): Promise<LinkDownload> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  try {
    const response = await pinnedFetch(
      url,
      {
        redirect: 'follow',
        signal,
        headers: { 'user-agent': LINK_FILE_USER_AGENT, accept: '*/*' },
      },
      {
        idleTimeoutMs: options.timeoutMs,
        ...(options.resolve === undefined ? {} : { resolve: options.resolve }),
      },
    );
    if (!response.ok) {
      await response.body?.cancel();
      return { ok: false, code: LinkFileResultCode.HTTP_ERROR, httpStatus: response.status };
    }
    const body = await readCapped(response, options.maxBytes);
    if (body === null) {
      return { ok: false, code: LinkFileResultCode.TOO_LARGE };
    }
    if (body.length === 0) {
      return { ok: false, code: LinkFileResultCode.EMPTY };
    }
    return {
      ok: true,
      buffer: body,
      contentType: mediaType(response.headers.get('content-type')),
      finalUrl: response.url === '' ? url : response.url,
      dispositionName: dispositionName(response.headers.get('content-disposition')),
    };
  } catch (error: unknown) {
    return { ok: false, code: signal.aborted ? LinkFileResultCode.TIMED_OUT : failureCode(error) };
  }
}

function failureCode(error: unknown): LinkFileResultCode {
  if (!(error instanceof PinnedEgressError)) {
    return LinkFileResultCode.UNREACHABLE;
  }
  switch (error.code) {
    case PinnedEgressErrorCode.BLOCKED_ADDRESS:
    case PinnedEgressErrorCode.METADATA_ADDRESS:
      return LinkFileResultCode.BLOCKED_ADDRESS;
    case PinnedEgressErrorCode.INVALID_URL:
    case PinnedEgressErrorCode.BLOCKED_PROTOCOL:
    case PinnedEgressErrorCode.URL_CREDENTIALS:
      return LinkFileResultCode.INVALID_LINK;
    case PinnedEgressErrorCode.TIMED_OUT:
      return LinkFileResultCode.TIMED_OUT;
    default:
      return LinkFileResultCode.UNREACHABLE;
  }
}

/** Null when the body is longer than `maxBytes`, whatever the server said its length was. */
async function readCapped(response: Response, maxBytes: number): Promise<Buffer | null> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return Buffer.alloc(0);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return Buffer.concat(chunks);
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

function mediaType(header: string | null): string {
  return (header ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

function dispositionName(header: string | null): string {
  const raw = header === null ? undefined : LINK_DISPOSITION_NAME.exec(header)?.[1];
  if (raw === undefined) {
    return '';
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
