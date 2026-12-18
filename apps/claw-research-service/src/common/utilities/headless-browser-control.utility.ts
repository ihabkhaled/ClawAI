import http, { type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import {
  HEADLESS_BROWSER_CONTROL_ENDPOINT,
  HEADLESS_BROWSER_CONTROL_MAX_BODY_BYTES,
  HEADLESS_BROWSER_CONTROL_TIMEOUT_MS,
} from '../constants/headless-fetch.constants';
import type { HeadlessRecycleResult } from '../types/headless-browser.types';
import type { HeadlessBrowserSupervisor } from './headless-browser-supervisor.utility';

const HTTP_OK = 200;
const HTTP_BAD_REQUEST = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_LARGE = 413;
const HTTP_ERROR = 500;
// invariant(wire): upper bound a memory size in the request may take (MB); anything above is not a size
const MAX_REQUEST_RSS_MB = 65_536;

function reply(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > HEADLESS_BROWSER_CONTROL_MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseMaxRssMb(body: string): number | undefined | 'invalid' {
  if (body.trim() === '') {
    return undefined;
  }
  try {
    const parsed = JSON.parse(body) as { maxRssMb?: unknown };
    if (parsed.maxRssMb === undefined) {
      return undefined;
    }
    const value = parsed.maxRssMb;
    return typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= MAX_REQUEST_RSS_MB
      ? value
      : 'invalid';
  } catch {
    return 'invalid';
  }
}

async function handle(
  supervisor: HeadlessBrowserSupervisor,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method === 'GET' && req.url === '/rss') {
    reply(res, HTTP_OK, { rssMb: await supervisor.rssMb() });
    return;
  }
  if (req.method === 'POST' && req.url === '/recycle') {
    const body = await readBody(req);
    if (body === null) {
      reply(res, HTTP_TOO_LARGE, { error: 'BODY_TOO_LARGE' });
      return;
    }
    const maxRssMb = parseMaxRssMb(body);
    if (maxRssMb === 'invalid') {
      reply(res, HTTP_BAD_REQUEST, { error: 'MAX_RSS_MB_INVALID' });
      return;
    }
    reply(res, HTTP_OK, await supervisor.recycle(maxRssMb));
    return;
  }
  reply(res, HTTP_NOT_FOUND, { error: 'NOT_FOUND' });
}

/** The control endpoint of the browser container: `GET /rss` and `POST /recycle` (body `{ "maxRssMb"?: n }`). */
export function createHeadlessBrowserControlServer(supervisor: HeadlessBrowserSupervisor): Server {
  return http.createServer((req, res) => {
    handle(supervisor, req, res).catch(() => {
      reply(res, HTTP_ERROR, { error: 'CONTROL_FAILED' });
    });
  });
}

async function call(path: string, init: RequestInit): Promise<unknown> {
  const url = `${HEADLESS_BROWSER_CONTROL_ENDPOINT}${path}`;
  assertSafeRequestUrl(url, declaredHost(HEADLESS_BROWSER_CONTROL_ENDPOINT));
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(HEADLESS_BROWSER_CONTROL_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`research-browser control ${path} answered ${String(response.status)}`);
  }
  return response.json();
}

/** Client side (research-service): how much memory the browser container's Chromium holds now, in MB. */
export async function readHeadlessBrowserRssMb(): Promise<number> {
  const data = (await call('/rss', { method: 'GET' })) as { rssMb: number };
  return data.rssMb;
}

/** Client side: restart Chromium in the browser container (only when over `maxRssMb`, if given). */
export async function requestHeadlessBrowserRecycle(
  maxRssMb?: number,
): Promise<HeadlessRecycleResult> {
  return (await call('/recycle', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(maxRssMb === undefined ? {} : { maxRssMb }),
  })) as HeadlessRecycleResult;
}
