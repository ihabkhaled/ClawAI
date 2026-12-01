import { sendPinnedRequest } from '@claw/shared-utilities';

import type { PinnedAddress, PinnedFetchInit } from '../../../common/types/ip-address.types';

/**
 * A GET that connects to ONE pre-validated IP address (TD-031).
 *
 * The URL keeps its hostname, so `Host:` and the TLS SNI/certificate check are
 * those of the real site; only the `lookup` step is overridden to return the
 * address `resolvePinnedAddress` already approved. Redirects are never followed
 * (the caller does it hop by hop and re-resolves each one). The sending is the
 * shared pinned request (ADR-245): a fresh connection every time, because a
 * pooled socket or an environment proxy would skip the pinned lookup.
 */
export function pinnedFetch(
  url: string,
  pin: PinnedAddress,
  init: PinnedFetchInit,
): Promise<Response> {
  return sendPinnedRequest(new URL(url), [pin], {
    method: 'GET',
    headers: new Headers(init.headers),
    body: null,
    signal: init.signal,
  });
}
