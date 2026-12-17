import { Injectable } from '@nestjs/common';
import { PinnedEgressError, pinnedFetch } from '@claw/shared-utilities';

import {
  GENERIC_DEFAULT_OUT_OF_CREDIT,
  GENERIC_DEFAULT_RATE_LIMITED,
  GENERIC_DEFAULT_RETRYABLE,
} from '../../search/constants/generic-http.constants';
import { buildGenericCall } from '../../search/utilities/generic-http-request.utility';
import {
  genericBaseUrlError,
  parseGenericMapping,
} from '../../search/utilities/generic-http-config.utility';
import { refusalSuffix } from '../utilities/vendor-refusal-kind.utility';
import { readReplyBody, readReplyText } from '../../search/utilities/provider-reply.utility';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';

/** One call of a mapped HTTP vendor row: the reply as parsed JSON (untrusted), read through the reply byte cap. */
@Injectable()
export class MappedReadClient {
  /**
   * Sends the mapping's request once, with `input` (search words or a public link) as the query value and `count`
   * as the count. Safety is the generic adapter's: https and a public host only, the connection pinned to a
   * checked address, no redirect, a JSON reply under the byte cap, the key only in the header or query parameter
   * the mapping names, and a fixed sentence for every failure.
   */
  async read(
    publicConfig: unknown,
    baseUrl: string,
    apiKey: string,
    input: string,
    count: number,
    timeoutMs: number,
    outer?: AbortSignal,
    extra?: Readonly<Record<string, string>>,
  ): Promise<unknown> {
    const mapping = parseGenericMapping(publicConfig);
    if (mapping === null || genericBaseUrlError(baseUrl) !== null) {
      throw new VendorReadError(VendorReadFailure.BLOCKED, 'Vendor mapping is not valid');
    }
    if (mapping.auth.in !== 'NONE' && apiKey.length === 0) {
      throw new VendorReadError(VendorReadFailure.BLOCKED, 'Vendor key is missing');
    }
    const call = buildGenericCall(mapping, baseUrl, apiKey, {
      request: { query: input, maxResults: count },
      query: input,
      count: Math.min(count, mapping.request.countMax ?? count),
      pageValue: null,
    });
    const url = new URL(call.url);
    for (const [name, value] of Object.entries(extra ?? {})) {
      url.searchParams.set(name, value);
    }
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response;
    try {
      response = await pinnedFetch(
        url.href,
        {
          method: call.method,
          headers: call.headers,
          body: call.body,
          signal: outer === undefined ? timeout : AbortSignal.any([outer, timeout]),
          redirect: 'error',
        },
        { httpsOnly: true },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError')
      ) {
        throw new VendorReadError(VendorReadFailure.TIMED_OUT, 'Vendor read timed out');
      }
      throw error instanceof PinnedEgressError
        ? new VendorReadError(
            VendorReadFailure.BLOCKED,
            'Vendor request was refused by the address guard',
          )
        : new VendorReadError(VendorReadFailure.UNREACHABLE, 'Vendor network error');
    }
    if (!response.ok) {
      let refusal: string | null = null;
      try {
        refusal = await readReplyText(response);
      } catch {
        await response.body?.cancel().catch(() => {});
      }
      throw this.statusError(response.status, mapping.errors, refusalSuffix(refusal));
    }
    if (!/json/iu.test(response.headers.get('content-type') ?? '')) {
      await response.body?.cancel().catch(() => {});
      throw new VendorReadError(VendorReadFailure.UNREADABLE, 'Vendor answer was not JSON');
    }
    let body: unknown;
    try {
      body = await readReplyBody(response);
    } catch {
      throw new VendorReadError(VendorReadFailure.UNREACHABLE, 'Vendor network error');
    }
    if (body === null) {
      throw new VendorReadError(VendorReadFailure.TOO_LARGE, 'Vendor answer was not readable');
    }
    return body;
  }

  private statusError(
    status: number,
    errors:
      | {
          outOfCredit?: number[] | undefined;
          rateLimited?: number[] | undefined;
          retryable?: number[] | undefined;
        }
      | undefined,
    kind: string,
  ): VendorReadError {
    if ((errors?.outOfCredit ?? GENERIC_DEFAULT_OUT_OF_CREDIT).includes(status)) {
      return new VendorReadError(
        VendorReadFailure.OUT_OF_CREDIT,
        `Vendor read failed: HTTP 402${kind}`,
      );
    }
    if ((errors?.rateLimited ?? GENERIC_DEFAULT_RATE_LIMITED).includes(status)) {
      return new VendorReadError(
        VendorReadFailure.RATE_LIMITED,
        `Vendor read failed: HTTP 429${kind}`,
      );
    }
    if ((errors?.retryable ?? GENERIC_DEFAULT_RETRYABLE).includes(status)) {
      return new VendorReadError(
        VendorReadFailure.UNREACHABLE,
        `Vendor read failed: HTTP 503${kind}`,
      );
    }
    return new VendorReadError(
      VendorReadFailure.UNREACHABLE,
      `Vendor read failed: HTTP ${String(status)}${kind}`,
    );
  }
}
