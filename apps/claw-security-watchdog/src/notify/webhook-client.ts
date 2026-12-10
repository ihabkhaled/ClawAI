import { createHmac } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request, type RequestOptions } from 'node:https';
import { isIP } from 'node:net';

import type { WatchdogWebhookConfig } from '../alerting/config';
import { isPublicAddress } from './webhook-target';

export const WEBHOOK_TIMEOUT_MS = 10_000;
export const WEBHOOK_TIMESTAMP_HEADER = 'x-claw-timestamp';
/** `sha256=<hex HMAC of "<timestamp>.<body>">`, sent only when a secret is set. */
export const WEBHOOK_SIGNATURE_HEADER = 'x-claw-signature';

export interface WebhookDeps {
  resolve: (hostname: string) => Promise<string[]>;
  /** Sends one request and returns the status code. Never follows a redirect. */
  send: (options: RequestOptions, body: string) => Promise<number>;
  now: () => Date;
}

async function resolveWithDns(hostname: string): Promise<string[]> {
  const timeout = new Promise<never>((_resolve, reject) => {
    setTimeout(() => reject(new Error('webhook DNS lookup timed out')), WEBHOOK_TIMEOUT_MS).unref();
  });
  const answers = await Promise.race([lookup(hostname, { all: true }), timeout]);
  return answers.map((answer) => answer.address);
}

export function sendHttps(options: RequestOptions, body: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const outgoing = request(
      { ...options, signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS) },
      (response) => {
        // The reply is never read: only the status matters.
        response.destroy();
        resolve(response.statusCode ?? 0);
      },
    );
    outgoing.on('error', (error: Error) => {
      const timedOut = error.name === 'AbortError' || error.name === 'TimeoutError';
      reject(
        timedOut
          ? new Error(
              `webhook not delivered: no answer within ${WEBHOOK_TIMEOUT_MS / 1000} seconds`,
            )
          : error,
      );
    });
    outgoing.end(body);
  });
}

const DEFAULT_DEPS: WebhookDeps = {
  resolve: resolveWithDns,
  send: sendHttps,
  now: () => new Date(),
};

/**
 * POSTs one JSON body to the operator's webhook. https only, and only to a public address: the name is
 * resolved here and the request goes to that exact address, so a second DNS answer cannot redirect it
 * inside the network. Throws unless the answer is 2xx. Errors never contain the URL, which often
 * carries a token.
 */
export async function postWebhook(
  config: WatchdogWebhookConfig,
  body: string,
  deps: WebhookDeps = DEFAULT_DEPS,
): Promise<void> {
  if (!URL.canParse(config.url)) throw new Error('webhook URL is not a valid URL');
  const url = new URL(config.url);
  if (url.protocol !== 'https:') throw new Error('webhook URL must use https');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const literal = isIP(hostname) !== 0;
  const addresses = literal ? [hostname] : await deps.resolve(hostname);
  const [address] = addresses;
  if (address === undefined || !addresses.every(isPublicAddress)) {
    throw new Error('webhook target is not a public address');
  }
  const timestamp = deps.now().toISOString();
  const signature =
    config.secret === null
      ? null
      : createHmac('sha256', config.secret).update(`${timestamp}.${body}`).digest('hex');
  const status = await deps.send(
    {
      method: 'POST',
      host: address,
      port: url.port === '' ? 443 : Number(url.port),
      path: `${url.pathname}${url.search}`,
      ...(literal ? {} : { servername: hostname }),
      agent: false,
      headers: {
        host: url.host,
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
        'user-agent': 'claw-security-watchdog',
        [WEBHOOK_TIMESTAMP_HEADER]: timestamp,
        ...(signature === null ? {} : { [WEBHOOK_SIGNATURE_HEADER]: `sha256=${signature}` }),
      },
    },
    body,
  );
  if (status < 200 || status >= 300) {
    const hint =
      status >= 300 && status < 400
        ? ' (a redirect, which is not followed: set the final URL)'
        : '';
    throw new Error(`webhook not delivered: the server answered HTTP ${status}${hint}`);
  }
}
