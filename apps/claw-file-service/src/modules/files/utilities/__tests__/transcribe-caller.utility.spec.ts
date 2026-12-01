// The caller watch is proven over a real HTTP connection: a caller that aborts its fetch is what a
// timed-out Live or Highlight call looks like to this service.

import { createServer, type ServerResponse } from 'node:http';
import { type AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { parseCallerTimeoutMs, watchTranscribeCaller } from '../transcribe-caller.utility';
import { type TranscribeChunkCaller } from '../../types/transcribe-chunk.types';

interface Seen {
  caller: TranscribeChunkCaller;
  before: boolean;
  after: boolean;
  /** How often the reply was reported as never written. */
  lost: number;
}

/** Serves one request, hands back what the watch said before and after the server answered. */
async function exchange(clientTimeoutMs: number, serverDelayMs: number): Promise<Seen> {
  let finish: (value: Seen) => void;
  const done = new Promise<Seen>((resolve) => (finish = resolve));
  const server = createServer((request, response: ServerResponse) => {
    request.resume();
    const header = request.headers['x-caller-timeout-ms'];
    const caller = watchTranscribeCaller(response, typeof header === 'string' ? header : undefined);
    setTimeout(() => {
      const before = caller.hasLeft();
      let lost = 0;
      caller.onUndelivered(() => void (lost += 1));
      response.end('ok', () => {});
      setTimeout(() => finish({ caller, before, after: caller.hasLeft(), lost }), 100);
    }, serverDelayMs);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await fetch(`http://127.0.0.1:${String(port)}/`, {
    method: 'POST',
    headers: { 'x-caller-timeout-ms': '20000' },
    body: 'x',
    signal: AbortSignal.timeout(clientTimeoutMs),
  })
    .then((reply) => reply.text())
    .catch(() => {});
  const result = await done;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return result;
}

describe('watchTranscribeCaller', () => {
  it('a caller that waits for its reply never counts as gone', async () => {
    const seen = await exchange(5_000, 50);
    expect(seen).toMatchObject({ before: false, after: false, lost: 0 });
    expect(seen.caller.timeoutMs).toBe(20_000);
  });

  it('a caller whose timeout fired is gone, before and after the late reply', async () => {
    const seen = await exchange(50, 400);
    expect(seen).toMatchObject({ before: true, after: true, lost: 1 });
  });
});

describe('parseCallerTimeoutMs', () => {
  it.each([
    ['20000', 20_000],
    ['5000', 5_000],
    ['150000', 150_000],
    [undefined, undefined],
    ['4999', undefined],
    ['150001', undefined],
    ['9999999999', undefined],
    ['2e4', undefined],
    ['-20000', undefined],
    ['20000, 60000', undefined],
    ['', undefined],
  ])('reads %s as %s', (header, expected) => {
    expect(parseCallerTimeoutMs(header)).toBe(expected);
  });
});
