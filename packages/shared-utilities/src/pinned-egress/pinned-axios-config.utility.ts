import http from 'node:http';
import https from 'node:https';

import type { AxiosRequestConfig } from 'axios';

import { PINNED_UNRESOLVED_SOCKET_CODE } from './pinned-egress.constants';
import { PinnedEgressError } from './pinned-egress.error';
import { PinnedEgressErrorCode } from './pinned-egress-error-code.enum';
import { createPinnedLookup } from './pinned-lookup.utility';
import { isPlatformChosenHost } from './platform-host.utility';
import { resolveApprovedAddresses } from './resolve-approved-addresses.utility';
import type { ApprovedAddress, PinnedAxiosOptions } from './pinned-egress.types';

/**
 * The pin for an axios call to a base URL typed into a connector (ADR-245). Spread the result
 * AFTER the request's own config. axios keeps its error shapes (`response.status`, `code`), which
 * the provider-failure classifiers and the billing paths read; `pinnedFetch` would change them.
 *
 * A host the platform chose gets `{}`: the ordinary client, unchanged. Any other host is resolved
 * once, every answer is checked (private is allowed for a connector base, cloud metadata never),
 * and the socket goes to a checked address only. The agents are new each time, so no pooled
 * socket is reused; no environment proxy and no redirect.
 *
 * Throws before anything is sent when the destination is refused.
 */
export async function pinnedAxiosConfig(
  url: string,
  options: PinnedAxiosOptions = {},
): Promise<AxiosRequestConfig> {
  const target = new URL(url);
  if (isPlatformChosenHost(target)) {
    return {};
  }
  const lookup = createPinnedLookup(await approvedForConnector(target.hostname, options));
  return {
    httpAgent: new http.Agent({ lookup }),
    httpsAgent: new https.Agent({ lookup }),
    proxy: false,
    maxRedirects: 0,
  };
}

/** A name that does not resolve is reported as Node would report it, so callers classify it. */
async function approvedForConnector(
  hostname: string,
  options: PinnedAxiosOptions,
): Promise<ApprovedAddress[]> {
  try {
    return await resolveApprovedAddresses(hostname, { ...options, allowPrivate: true });
  } catch (error: unknown) {
    if (error instanceof PinnedEgressError && error.code === PinnedEgressErrorCode.UNRESOLVED) {
      throw Object.assign(new Error(error.message, { cause: error }), {
        code: PINNED_UNRESOLVED_SOCKET_CODE,
      });
    }
    throw error;
  }
}
