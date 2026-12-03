// 2026-11-30: a large body is parsed whole before any route runs, so concurrent uploads could not
// be bounded inside a route. The admission runs before the body parser.

import { createServer, request as httpRequest, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import express, { type Express } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  REQUEST_BODY_BUDGET_BYTES,
  REQUEST_BODY_BYPASS_BYTES,
} from '../../constants/whole-file-memory.constants';
import { ByteBudget } from '../byte-budget.utility';
import { createRequestBodyAdmission, declaredBodyBytes } from '../request-body-admission.utility';

describe('declaredBodyBytes', () => {
  it('reads Content-Length, weighs a body with no length as unknown, and none as zero', () => {
    expect(declaredBodyBytes({ 'content-length': '1048576' })).toBe(1_048_576);
    expect(declaredBodyBytes({ 'transfer-encoding': 'chunked' })).toBeNaN();
    expect(declaredBodyBytes({})).toBe(0);
  });
});

// A real express app on a real socket: what matters is when the body parser gets the body.
describe('createRequestBodyAdmission', () => {
  const BIG = 'x'.repeat(REQUEST_BODY_BYPASS_BYTES + 1024);
  let server: Server | undefined;
  /** Requests whose body has been parsed and whose route is running. */
  let arrived: string[];
  let finish: Map<string, () => void>;

  const listen = async (budget: ByteBudget): Promise<number> => {
    arrived = [];
    finish = new Map();
    const app: Express = express();
    app.use(createRequestBodyAdmission(budget));
    app.use(express.text({ limit: '80mb', type: '*/*' }));
    app.post('/:name', (req, res) => {
      const name = String(req.params['name']);
      arrived.push(name);
      // Only the status is read; nothing from the request is sent back.
      finish.set(name, () => res.status(201).end());
    });
    server = createServer(app);
    await new Promise<void>((resolve) => server?.listen(0, resolve));
    return (server.address() as AddressInfo).port;
  };

  const post = (port: number, name: string, body: string) => {
    const sent = httpRequest({
      port,
      method: 'POST',
      path: `/${name}`,
      headers: { 'content-type': 'text/plain', 'content-length': String(Buffer.byteLength(body)) },
    });
    const answered = new Promise<number>((resolve) => {
      sent.on('response', (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      sent.on('error', () => resolve(0));
    });
    sent.end(body);
    return { sent, answered };
  };

  const until = async (check: () => boolean): Promise<void> => {
    for (let i = 0; i < 400 && !check(); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(check()).toBe(true);
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
  const oneLargeBody = () =>
    new ByteBudget(REQUEST_BODY_BYPASS_BYTES + 2048, REQUEST_BODY_BYPASS_BYTES, 60_000);

  afterEach(async () => {
    server?.closeAllConnections();
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  });

  it('reads the second large body only after the first request has been answered', async () => {
    const budget = oneLargeBody();
    const port = await listen(budget);
    const first = post(port, 'first', BIG);
    await until(() => arrived.includes('first'));
    const second = post(port, 'second', BIG);
    await until(() => budget.queued === 1);
    await settle();
    expect(arrived).toEqual(['first']);

    finish.get('first')?.();
    await until(() => arrived.includes('second'));
    finish.get('second')?.();

    await expect(first.answered).resolves.toBe(201);
    await expect(second.answered).resolves.toBe(201);
  });

  it('never holds back a small request', async () => {
    const budget = oneLargeBody();
    const port = await listen(budget);
    post(port, 'first', BIG);
    await until(() => arrived.includes('first'));

    const small = post(port, 'small', 'hello');
    await until(() => arrived.includes('small'));
    finish.get('small')?.();

    await expect(small.answered).resolves.toBe(201);
    finish.get('first')?.();
  });

  // The sender may have delivered the whole body before leaving, so the route can still run; what
  // must hold is that its place comes back.
  it('gives the place of a sender that gave up while waiting to the next one', async () => {
    const budget = oneLargeBody();
    const port = await listen(budget);
    post(port, 'first', BIG);
    await until(() => arrived.includes('first'));
    const gone = post(port, 'gone', BIG);
    await until(() => budget.queued === 1);
    gone.sent.destroy();
    post(port, 'third', BIG);
    await until(() => budget.queued === 2);

    finish.get('first')?.();
    await until(() => arrived.includes('third'));
    finish.get('third')?.();
    await until(() => !budget.wouldWait(REQUEST_BODY_BYPASS_BYTES + 1024));
  });

  it('never calls the route for a response that is already gone, and keeps no place', async () => {
    const budget = oneLargeBody();
    const next = vi.fn();
    const request = {
      method: 'POST',
      path: '/api/v1/files/upload',
      headers: { 'content-length': String(REQUEST_BODY_BYPASS_BYTES + 1024) },
      socket: { destroyed: true },
    };

    createRequestBodyAdmission(budget)(request as never, { destroyed: true } as never, next);
    await settle();

    expect(next).not.toHaveBeenCalled();
    expect(budget.wouldWait(REQUEST_BODY_BYPASS_BYTES + 1024)).toBe(false);
  });

  it('lets the stream scan route through without weighing or holding a place (its body is piped, never held)', async () => {
    const budget = oneLargeBody();
    // The only place is taken by an ordinary upload for as long as this test wants.
    let release: () => void = () => {
      // replaced when the place is taken
    };
    void budget.run(
      REQUEST_BODY_BYPASS_BYTES + 1024,
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const next = vi.fn();
    const request = {
      method: 'POST',
      path: '/api/v1/internal/files/scan-stream',
      headers: { 'content-length': String(1_500_000_000) },
      socket: { destroyed: false },
    };

    createRequestBodyAdmission(budget)(request as never, { destroyed: false } as never, next);

    expect(next).toHaveBeenCalledTimes(1);
    release();
  });

  it('keeps one body of the largest accepted size inside the real budget', () => {
    expect(REQUEST_BODY_BUDGET_BYTES).toBeGreaterThanOrEqual(75 * 1024 * 1024);
  });
});
