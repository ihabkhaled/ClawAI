import { Injectable } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { HIGHLIGHT_GOOGLE_MAX_RESPONSE_BYTES } from '../constants/highlight-youtube-http.constants';
import type {
  HighlightGoogleRequest,
  HighlightGoogleResponse,
} from '../types/highlight-google.types';

/**
 * The one door to Google. Redirects are never followed (a 308 is the upload protocol's own answer),
 * every call has a timeout, the answer is read up to a bound, and nothing is logged: the request
 * carries tokens, codes and secrets.
 */
@Injectable()
export class HighlightGoogleHttpClient {
  /** Null when no answer came back (network failure, timeout or abort). */
  async send(request: HighlightGoogleRequest): Promise<HighlightGoogleResponse | null> {
    const timeout = AbortSignal.timeout(request.timeoutMs);
    try {
      assertSafeRequestUrl(request.url, declaredHost(request.allowedBase));
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        redirect: 'manual',
        signal: request.signal === undefined ? timeout : AbortSignal.any([request.signal, timeout]),
        ...(request.body === undefined ? {} : { body: request.body }),
      });
      return {
        status: response.status,
        headers: response.headers,
        text: await this.readText(response),
      };
    } catch {
      return null;
    }
  }

  /** A body that is too large or breaks off reads as empty; the status still counts. */
  private async readText(response: Response): Promise<string> {
    if (response.body === null) return '';
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for await (const chunk of response.body) {
        const bytes = chunk as Uint8Array;
        size += bytes.byteLength;
        if (size > HIGHLIGHT_GOOGLE_MAX_RESPONSE_BYTES) return '';
        chunks.push(bytes);
      }
    } catch {
      return '';
    }
    return Buffer.concat(chunks).toString('utf8');
  }
}
