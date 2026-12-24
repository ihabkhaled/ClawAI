import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

import {
  assertSafeRequestUrl,
  PinnedEgressError,
  PinnedEgressErrorCode,
  pinnedFetch,
} from '@claw/shared-utilities';

import {
  PROVIDER_MEDIA_TIMEOUT_CODE,
  PROVIDER_MEDIA_UNRESOLVED_CODE,
  providerMediaResolution,
} from '../../image-generation/constants/provider-media-download.constants';
import type { ProviderMediaDownloadOptions } from '../../image-generation/types/provider-media-download.types';

/**
 * Opens a clip link a PROVIDER named as a stream, with the same checks as `downloadProviderMedia`
 * (host list, public addresses only, connection pinned to a checked address, no redirect followed),
 * but without reading the body: the caller pipes it to a file. A failed answer is thrown in the shape
 * the provider-failure classifiers read (`response.status`). The size cap is the caller's, applied
 * while the body is written.
 */
export async function openProviderClip(
  url: string,
  options: Omit<ProviderMediaDownloadOptions, 'maxBytes'>,
): Promise<Readable> {
  const target = assertSafeRequestUrl(url, options.allowedHosts);
  try {
    const response = await pinnedFetch(
      target,
      { headers: options.headers, signal: AbortSignal.timeout(options.timeoutMs) },
      { allowPrivate: options.allowPrivate, resolve: providerMediaResolution.resolve },
    );
    if (!response.ok || response.body === null) {
      await response.body?.cancel();
      throw Object.assign(new Error(`Request failed with status code ${String(response.status)}`), {
        response: { status: response.ok ? 502 : response.status },
      });
    }
    return Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>);
  } catch (error: unknown) {
    throw asTransportFailure(error);
  }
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
