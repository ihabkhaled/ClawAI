import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express, { type Request, type Response } from 'express';
import { vi } from 'vitest';

import { InferenceProxyManager } from '../managers/inference-proxy.manager';

/**
 * 2026-11-30: the proxy aborted llama-server from `req.on('close')`. On this Node the request's `close` fires as soon
 * as its body has been read, which the body parser has done before the handler runs, so the listener never heard the
 * caller leave and llama-server generated to the end. This drives the real proxy behind a real body parser.
 */
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

/** How long the fake llama-server keeps generating when nobody cancels it. */
const GENERATES_FOR_MS = 1_500;

let upstream: Server;
let proxy: Server;
let proxyUrl: string;
let upstreamCalls: { closedByCaller: boolean }[];
/** Set when a test wants the upstream to answer instead of keeping the request open. */
let answersAfterMs: number | undefined;
/** The controller's wait for the model before it proxies. */
let delayBeforeProxyMs: number;

beforeAll(async () => {
  upstream = createServer((request, response) => {
    request.resume();
    const call = { closedByCaller: false };
    upstreamCalls.push(call);
    const timer = setTimeout(() => {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { content: 'done' } }] }));
    }, answersAfterMs ?? GENERATES_FOR_MS);
    response.on('close', () => {
      if (!response.writableEnded) {
        call.closedByCaller = true;
        clearTimeout(timer);
      }
    });
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const port = (upstream.address() as AddressInfo).port;
  appConfigGet.mockReturnValue({
    LLAMACPP_BIND_HOST: '127.0.0.1',
    LLAMACPP_REASONING_EXTRACTION_ENABLED: true,
  });

  const manager = new InferenceProxyManager();
  const app = express();
  app.use(express.json());
  app.post('/v1/chat/completions', (request: Request, response: Response) => {
    // As the controller does: an await (the model readiness check) before the proxy.
    void new Promise((resolve) => setTimeout(resolve, delayBeforeProxyMs)).then(() =>
      manager.proxyChat(request, response, port, request.body),
    );
  });
  proxy = createServer(app);
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  proxyUrl = `http://127.0.0.1:${String((proxy.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  for (const server of [proxy, upstream]) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

beforeEach(() => {
  upstreamCalls = [];
  answersAfterMs = undefined;
  delayBeforeProxyMs = 5;
});

const ask = (stream: boolean, signal?: AbortSignal): Promise<globalThis.Response> =>
  fetch(`${proxyUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'hi' }], stream }),
    ...(signal === undefined ? {} : { signal }),
  });

describe('llama.cpp proxy when the caller leaves', () => {
  it.each([
    ['a buffered', false],
    ['a streamed', true],
  ])('cancels llama-server for %s request', async (_label, stream) => {
    const caller = new AbortController();
    const answer = ask(stream, caller.signal).catch((error: unknown) => error);
    await vi.waitFor(() => expect(upstreamCalls).toHaveLength(1), { timeout: 5_000, interval: 10 });

    caller.abort();

    await vi.waitFor(() => expect(upstreamCalls[0]?.closedByCaller).toBe(true), {
      timeout: GENERATES_FOR_MS - 500,
      interval: 10,
    });
    await answer;
  });

  // The model can take minutes to load, and the caller may be gone before the proxy is ever reached.
  it('sends llama-server nothing it would keep generating when the caller left during the model load', async () => {
    const caller = new AbortController();
    delayBeforeProxyMs = 150;
    const answer = ask(false, caller.signal).catch((error: unknown) => error);
    await new Promise((resolve) => setTimeout(resolve, 40));
    caller.abort();
    await answer;
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(upstreamCalls.every((call) => call.closedByCaller)).toBe(true);
  });

  it('leaves a request whose caller waits answered in full', async () => {
    answersAfterMs = 20;

    const response = await ask(false);

    await expect(response.json()).resolves.toMatchObject({
      choices: [{ message: { content: 'done' } }],
    });
    expect(upstreamCalls[0]?.closedByCaller).toBe(false);
  });
});
