import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { resetInternalHostAllowlist } from '@claw/shared-utilities';
import { vi } from 'vitest';

/**
 * 2026-11-30: chat-service aborts its request on Stop, but this service did not pass that on: the Ollama runtime
 * kept generating an answer nobody would read. This runs the real controller, service, manager and runtime adapter
 * over HTTP against a local stand-in for the runtime. No other address is called.
 */
const { appConfigGet } = vi.hoisted(() => ({ appConfigGet: vi.fn() }));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: appConfigGet } }));

/** How long the fake runtime keeps generating when nobody cancels it. */
const GENERATES_FOR_MS = 1_500;

type RuntimeCall = {
  path: string;
  body: Record<string, unknown>;
  closedByCaller: boolean;
};

let runtime: Server;
let app: INestApplication;
let serviceUrl: string;
let calls: RuntimeCall[];
let replyAfterMs: number;

const reply = (path: string, model: unknown): Record<string, unknown> =>
  path === '/api/chat'
    ? { model, message: { role: 'assistant', content: 'done' }, done: true }
    : { model, created_at: '', response: 'done', done: true };

beforeAll(async () => {
  runtime = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<
        string,
        unknown
      >;
      const call: RuntimeCall = { path: request.url ?? '', body, closedByCaller: false };
      calls.push(call);
      // A request with nothing to answer only loads the model, and returns at once.
      const loadOnly = body['prompt'] === undefined && body['messages'] === undefined;
      const timer = setTimeout(
        () => {
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end(JSON.stringify(reply(call.path, body['model'])));
        },
        loadOnly ? 0 : replyAfterMs,
      );
      response.on('close', () => {
        if (!response.writableEnded) {
          call.closedByCaller = true;
          clearTimeout(timer);
        }
      });
    });
  });
  await new Promise<void>((resolve) => runtime.listen(0, '127.0.0.1', resolve));
  const runtimeUrl = `http://127.0.0.1:${String((runtime.address() as AddressInfo).port)}`;
  vi.stubEnv('OLLAMA_BASE_URL', runtimeUrl);
  resetInternalHostAllowlist();
  appConfigGet.mockReturnValue({
    OLLAMA_BASE_URL: runtimeUrl,
    OLLAMA_GENERATE_TIMEOUT_MS: 20_000,
    OLLAMA_CHAT_TIMEOUT_MS: 20_000,
    VLLM_BASE_URL: runtimeUrl,
    LLAMACPP_BASE_URL: runtimeUrl,
    LOCALAI_BASE_URL: runtimeUrl,
    COMFYUI_BASE_URL: runtimeUrl,
  });

  // The runtime adapters are built when their factory is first imported, so import after the config is set.
  const { OllamaController } = await import('../ollama.controller');
  const { OllamaService } = await import('../ollama.service');
  const { OllamaManager } = await import('../managers/ollama.manager');
  const manager = new OllamaManager({} as never, {} as never, {} as never, {} as never);
  const service = new OllamaService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    manager,
    {} as never,
    {} as never,
  );
  // Boot-time model sync is not what this spec is about, and it would call the runtime.
  service.onModuleInit = async () => {};
  const moduleRef = await Test.createTestingModule({
    controllers: [OllamaController],
    providers: [{ provide: OllamaService, useValue: service }],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  serviceUrl = `http://127.0.0.1:${String((app.getHttpServer().address() as AddressInfo).port)}`;
  // The first import compiles the service and the framework.
}, 90_000);

afterAll(async () => {
  await app.close();
  runtime.closeAllConnections();
  await new Promise<void>((resolve) => runtime.close(() => resolve()));
  vi.unstubAllEnvs();
  resetInternalHostAllowlist();
});

beforeEach(() => {
  calls = [];
  replyAfterMs = GENERATES_FOR_MS;
});

const ask = (
  path: string,
  body: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<Response> =>
  fetch(`${serviceUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });

describe.each([
  ['/ollama/generate', '/api/generate', { model: 'qwen3:4b', prompt: 'hi', keepAlive: '30m' }],
  [
    '/ollama/chat',
    '/api/chat',
    { model: 'qwen3:4b', messages: [{ role: 'user', content: 'hi' }], keepAlive: '30m' },
  ],
])('a caller that leaves during %s', (route, runtimePath, body) => {
  it('cancels the runtime request, then only keeps the model loading', async () => {
    const caller = new AbortController();
    const answer = ask(route, body, caller.signal).catch((error: unknown) => error);
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 5_000, interval: 10 });

    caller.abort();

    await vi.waitFor(() => expect(calls[0]?.closedByCaller).toBe(true), {
      timeout: GENERATES_FOR_MS - 500,
      interval: 10,
    });
    expect(calls[0]?.path).toBe(runtimePath);
    // The runtime abandons a model it was still loading when its caller leaves, so a caller with a short timeout
    // could keep a cold model from ever loading. The follow-up asks only for the load: no prompt, nothing generated.
    await vi.waitFor(() => expect(calls).toHaveLength(2), { timeout: 1_000, interval: 10 });
    expect(calls[1]).toMatchObject({
      path: '/api/generate',
      body: { model: 'qwen3:4b', keep_alive: '30m' },
    });
    expect(Object.keys(calls[1]?.body ?? {}).sort()).toEqual(['keep_alive', 'model']);
    await answer;
  });

  it('leaves a request whose caller waits exactly as before: one runtime call, answered', async () => {
    replyAfterMs = 20;

    const response = await ask(route, body);

    expect(response.status).toBeLessThan(300);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.closedByCaller).toBe(false);
  });
});

describe('a caller that leaves during a cloud model run', () => {
  it('cancels the runtime request and asks for no load: a cloud model has nothing to load', async () => {
    const caller = new AbortController();
    const answer = ask(
      '/ollama/generate',
      { model: 'kimi-k2.6:cloud', prompt: 'hi' },
      caller.signal,
    ).catch((error: unknown) => error);
    await vi.waitFor(() => expect(calls).toHaveLength(1), { timeout: 5_000, interval: 10 });

    caller.abort();

    await vi.waitFor(() => expect(calls[0]?.closedByCaller).toBe(true), {
      timeout: GENERATES_FOR_MS - 500,
      interval: 10,
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(calls).toHaveLength(1);
    await answer;
  });
});
