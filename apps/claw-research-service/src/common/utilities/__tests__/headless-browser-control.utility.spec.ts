import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

import { vi } from 'vitest';

import {
  createHeadlessBrowserControlServer,
  readHeadlessBrowserRssMb,
  requestHeadlessBrowserRecycle,
} from '../headless-browser-control.utility';
import type { HeadlessBrowserSupervisor } from '../headless-browser-supervisor.utility';

describe('headless browser control endpoint', () => {
  let server: Server;
  let base: string;
  const supervisor = {
    rssMb: vi.fn().mockResolvedValue(321),
    recycle: vi.fn().mockResolvedValue({ recycled: true, rssMb: 321 }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    server = createHeadlessBrowserControlServer(supervisor as unknown as HeadlessBrowserSupervisor);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });
  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('reports the memory of the browser', async () => {
    const res = await fetch(`${base}/rss`);
    expect(await res.json()).toEqual({ rssMb: 321 });
  });

  it('restarts the browser, with or without a size', async () => {
    await fetch(`${base}/recycle`, { method: 'POST', body: '{}' });
    expect(supervisor.recycle).toHaveBeenLastCalledWith(undefined);
    await fetch(`${base}/recycle`, { method: 'POST', body: '{"maxRssMb":1200}' });
    expect(supervisor.recycle).toHaveBeenLastCalledWith(1200);
  });

  it('refuses a size that is not a whole number in range, and a body that is too large', async () => {
    for (const body of ['{"maxRssMb":"1"}', '{"maxRssMb":-1}', '{"maxRssMb":1.5}', 'nope']) {
      expect((await fetch(`${base}/recycle`, { method: 'POST', body })).status).toBe(400);
    }
    const big = await fetch(`${base}/recycle`, { method: 'POST', body: 'x'.repeat(5_000) });
    expect(big.status).toBe(413);
    expect(supervisor.recycle).not.toHaveBeenCalled();
  });

  it('answers 404 to anything else', async () => {
    expect((await fetch(`${base}/other`)).status).toBe(404);
    expect((await fetch(`${base}/recycle`)).status).toBe(404);
  });
});

describe('headless browser control client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the memory and asks for a restart at the research-browser control port', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ rssMb: 321 }))
      .mockResolvedValueOnce(Response.json({ recycled: true, rssMb: 12 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(readHeadlessBrowserRssMb()).resolves.toBe(321);
    await expect(requestHeadlessBrowserRecycle(900)).resolves.toEqual({
      recycled: true,
      rssMb: 12,
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://research-browser:3301/rss');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://research-browser:3301/recycle');
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'POST',
      body: '{"maxRssMb":900}',
    });
  });

  it('fails when the control endpoint answers with an error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('no', { status: 500 })));

    await expect(requestHeadlessBrowserRecycle()).rejects.toThrow(
      'research-browser control /recycle answered 500',
    );
  });
});
