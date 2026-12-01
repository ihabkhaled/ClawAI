import {
  assertSafeRequestUrl,
  PinnedEgressError,
  PinnedEgressErrorCode,
  pinnedFetch,
} from '@claw/shared-utilities';

import {
  PROVIDER_MEDIA_MAX_BYTES,
  PROVIDER_MEDIA_TIMEOUT_CODE,
  PROVIDER_MEDIA_UNRESOLVED_CODE,
  providerMediaResolution,
} from '../constants/provider-media-download.constants';
import type { ProviderMediaDownloadOptions } from '../types/provider-media-download.types';

/**
 * Downloads a link a PROVIDER named in its answer (a dall-e image, a Grok or Veo clip).
 *
 * Nobody configured that host, so the text checks are not enough: the name is resolved once,
 * every answer is checked and the connection goes to a checked address only (ADR-245). No
 * redirect is followed, so a key sent here never travels further. A failed answer is thrown in
 * the shape the provider-failure classifiers read (`response.status`).
 */
export async function downloadProviderMedia(
  url: string,
  options: ProviderMediaDownloadOptions,
): Promise<Buffer> {
  const target = assertSafeRequestUrl(url, options.allowedHosts);
  try {
    const response = await pinnedFetch(
      target,
      { headers: options.headers, signal: AbortSignal.timeout(options.timeoutMs) },
      { allowPrivate: options.allowPrivate, resolve: providerMediaResolution.resolve },
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(new Error(`Request failed with status code ${String(response.status)}`), {
        response: { status: response.status },
      });
    }
    return await readCapped(response, options.maxBytes ?? PROVIDER_MEDIA_MAX_BYTES);
  } catch (error: unknown) {
    throw asTransportFailure(error);
  }
}

async function readCapped(response: Response, maxBytes: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  // Leaving the loop early cancels the stream, so an oversized body is not read further.
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) {
      throw new Error(`provider media is larger than ${String(maxBytes)} bytes`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The pinned client's timeout and lookup failures, under the codes the classifiers know. */
function asTransportFailure(error: unknown): unknown {
  const pinned = error instanceof PinnedEgressError ? error.code : undefined;
  if (pinned === PinnedEgressErrorCode.UNRESOLVED) {
    return Object.assign(new Error('provider media host did not resolve', { cause: error }), {
      code: PROVIDER_MEDIA_UNRESOLVED_CODE,
    });
  }
  const timedOut = error instanceof Error && error.name === 'TimeoutError';
  if (timedOut || pinned === PinnedEgressErrorCode.TIMED_OUT) {
    return Object.assign(new Error('provider media download timed out', { cause: error }), {
      code: PROVIDER_MEDIA_TIMEOUT_CODE,
    });
  }
  return error;
}
