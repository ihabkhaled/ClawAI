import { request as httpRequestNode } from 'node:http';
import { request as httpsRequestNode } from 'node:https';

import { Injectable } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import {
  HIGHLIGHT_GATEWAY_AUTH_SCHEME,
  HIGHLIGHT_GATEWAY_MAX_REPLY_BYTES,
  HIGHLIGHT_GATEWAY_URL_PREFIX,
} from '../../gateway/constants/highlight-gateway.constants';
import { HighlightGatewayUnavailableError } from '../errors/highlight-gateway-unavailable.error';
import type {
  HighlightGatewayAnswer,
  HighlightGatewayCallOptions,
} from '../types/highlight-worker.types';

/**
 * One POST to the gateway. Node's own request, not fetch: a picked call may hold the response for
 * many minutes, longer than fetch's five-minute header timeout. No redirect is followed, the reply is
 * bounded and nothing is logged. TLS is verified against NODE_EXTRA_CA_CERTS.
 */
@Injectable()
export class HighlightGatewayTransportClient {
  post(
    path: string,
    body: unknown,
    options: HighlightGatewayCallOptions,
  ): Promise<HighlightGatewayAnswer> {
    const config = AppConfig.get();
    const base = config.LIVE_SERVICE_URL ?? '';
    const url = assertSafeRequestUrl(
      `${base}${HIGHLIGHT_GATEWAY_URL_PREFIX}/${path}`,
      declaredHost(base),
    );
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    const send = url.protocol === 'https:' ? httpsRequestNode : httpRequestNode;
    const signal = AbortSignal.any([
      AbortSignal.timeout(options.timeoutMs),
      ...(options.signal === undefined ? [] : [options.signal]),
    ]);
    return new Promise((resolve, reject) => {
      const fail = (status: number | null): void => {
        reject(new HighlightGatewayUnavailableError(status));
      };
      const outgoing = send(
        url,
        {
          method: 'POST',
          signal,
          // One connection a call: a kept socket the API closed would fail a call never sent.
          agent: false,
          headers: {
            'content-type': 'application/json',
            'content-length': payload.length,
            authorization: `${HIGHLIGHT_GATEWAY_AUTH_SCHEME}${config.HIGHLIGHT_WORKER_TOKEN ?? ''}`,
          },
        },
        (response) => {
          const chunks: Buffer[] = [];
          let size = 0;
          response.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > HIGHLIGHT_GATEWAY_MAX_REPLY_BYTES) {
              outgoing.destroy();
              fail(response.statusCode ?? null);
              return;
            }
            chunks.push(chunk);
          });
          response.on('error', () => fail(response.statusCode ?? null));
          response.on('aborted', () => fail(response.statusCode ?? null));
          response.on('end', () => {
            resolve({ status: response.statusCode ?? 0, body: this.parse(chunks) });
          });
        },
      );
      outgoing.on('error', () => fail(null));
      outgoing.end(payload);
    });
  }

  private parse(chunks: readonly Buffer[]): unknown {
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    } catch {
      return null;
    }
  }
}
