import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLAMAV_STREAM_SHORT_ERROR_CODE,
  CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE,
  CLAMAV_STREAM_TOO_LARGE_ERROR_CODE,
} from '../../constants/clamav.constants';
import { ClamavSocketError } from '../../errors/clamav-socket.error';
import { clamErrorCode, sendInstreamStream } from '../clamav-scanner.utility';

// A real TCP server stands in for clamd and parses the INSTREAM frames the way clamd does.

const noop = (): void => {
  // nothing to do
};
type Seen = { frames: number[]; terminated: boolean; closed: boolean; socket: Socket };
const open: Server[] = [];
const sockets = new Set<Socket>();

const clamd = async (
  onTerminator: (seen: Seen) => void,
  onFirstFrame?: (seen: Seen) => void,
): Promise<{ port: number; seen: Seen[] }> => {
  const seen: Seen[] = [];
  const server = createServer((socket) => {
    sockets.add(socket);
    const entry: Seen = { frames: [], terminated: false, closed: false, socket };
    seen.push(entry);
    socket.on('close', () => {
      entry.closed = true;
      sockets.delete(socket);
    });
    socket.on('error', noop);
    let buf = Buffer.alloc(0);
    let started = false;
    let need = 0;
    socket.on('data', (data: Buffer) => {
      buf = Buffer.concat([buf, data]);
      if (!started && buf.length >= 10) {
        buf = buf.subarray(10);
        started = true;
      }
      while (started && buf.length >= 4) {
        if (need === 0) {
          need = buf.readUInt32BE(0);
          buf = buf.subarray(4);
          if (need === 0) {
            entry.terminated = true;
            onTerminator(entry);
            return;
          }
        }
        if (buf.length < need) {
          return;
        }
        entry.frames.push(need);
        buf = buf.subarray(need);
        need = 0;
        if (entry.frames.length === 1) {
          onFirstFrame?.(entry);
        }
      }
    });
  });
  open.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as AddressInfo).port, seen };
};

afterEach(async () => {
  vi.useRealTimers();
  for (const socket of sockets) {
    socket.destroy();
  }
  await Promise.all(open.splice(0).map((server) => new Promise((done) => server.close(done))));
});

const opts = (
  expectedBytes: number,
  extra: Partial<{ signal: AbortSignal; idleMs: number; frameBytes: number }> = {},
): Parameters<typeof sendInstreamStream>[3] => ({
  signal: new AbortController().signal,
  expectedBytes,
  connectMs: 1_000,
  idleMs: 1_000,
  frameBytes: 1_000,
  ...extra,
});

async function* pieces(...sizes: number[]): AsyncGenerator<Buffer> {
  for (const size of sizes) {
    yield Buffer.alloc(size, 1);
  }
}

describe('sendInstreamStream (real socket)', () => {
  it('frames the body (a big piece is split), ends it with the zero frame and returns the verdict', async () => {
    const { port, seen } = await clamd((entry) => entry.socket.end('stream: OK\0'));
    await expect(
      sendInstreamStream('127.0.0.1', port, pieces(2_500, 400), opts(2_900)),
    ).resolves.toBe('stream: OK');
    expect(seen[0]?.frames).toEqual([1_000, 1_000, 500, 400]);
    expect(seen[0]?.terminated).toBe(true);
  });

  it('a body longer than it declared ends at once, with the caller error, and clamd is cut off', async () => {
    const { port, seen } = await clamd((entry) => entry.socket.end('stream: OK\0'));
    const error = await sendInstreamStream('127.0.0.1', port, pieces(600, 600), opts(1_000)).catch(
      (caught: unknown) => caught,
    );
    expect(clamErrorCode(error)).toBe(CLAMAV_STREAM_TOO_LARGE_ERROR_CODE);
    await vi.waitFor(() => expect(seen[0]?.closed).toBe(true));
    expect(seen[0]?.terminated).toBe(false);
  });

  it('a body shorter than it declared is refused WITHOUT the zero frame, so clamd never scans a partial file', async () => {
    const { port, seen } = await clamd((entry) => entry.socket.end('stream: OK\0'));
    const error = await sendInstreamStream('127.0.0.1', port, pieces(500), opts(1_000)).catch(
      (caught: unknown) => caught,
    );
    expect(clamErrorCode(error)).toBe(CLAMAV_STREAM_SHORT_ERROR_CODE);
    await vi.waitFor(() => expect(seen[0]?.closed).toBe(true));
    expect(seen[0]?.terminated).toBe(false);
  });

  it('a reply that comes before the end is the verdict, and the rest of the body is not sent', async () => {
    const { port, seen } = await clamd(noop, (entry) =>
      entry.socket.write('INSTREAM size limit exceeded. ERROR\0'),
    );
    await expect(
      sendInstreamStream(
        '127.0.0.1',
        port,
        pieces(...Array.from({ length: 200 }, () => 1_000)),
        opts(200_000),
      ),
    ).resolves.toBe('INSTREAM size limit exceeded. ERROR');
    await vi.waitFor(() => expect(seen[0]?.closed).toBe(true));
  });

  it('a body iteration that throws is the sender-left error', async () => {
    const { port } = await clamd((entry) => entry.socket.end('stream: OK\0'));
    async function* broken(): AsyncGenerator<Buffer> {
      yield Buffer.alloc(10);
      throw new Error('aborted');
    }
    const error = await sendInstreamStream('127.0.0.1', port, broken(), opts(100)).catch(
      (caught: unknown) => caught,
    );
    expect(clamErrorCode(error)).toBe(CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE);
  });

  it('the signal aborts the exchange with its reason and closes clamd', async () => {
    const { port, seen } = await clamd(noop);
    const abort = new AbortController();
    async function* slow(): AsyncGenerator<Buffer> {
      yield Buffer.alloc(10);
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
    const pending = sendInstreamStream(
      '127.0.0.1',
      port,
      slow(),
      opts(100, { signal: abort.signal, idleMs: 10_000 }),
    );
    setTimeout(() => abort.abort(new ClamavSocketError('ETIMEDOUT', 'deadline')), 50);
    await expect(pending).rejects.toThrow('deadline');
    await vi.waitFor(() => expect(seen[0]?.closed).toBe(true));
  });

  it('a sender that goes quiet ends at the idle time (ETIMEDOUT)', async () => {
    const { port } = await clamd(noop);
    async function* quiet(): AsyncGenerator<Buffer> {
      yield Buffer.alloc(10);
      await new Promise((resolve) => setTimeout(resolve, 5_000));
    }
    const error = await sendInstreamStream(
      '127.0.0.1',
      port,
      quiet(),
      opts(100, { idleMs: 60 }),
    ).catch((caught: unknown) => caught);
    expect(clamErrorCode(error)).toBe('ETIMEDOUT');
  });

  it('a clamd that is not there is ECONNREFUSED, once', async () => {
    const { port } = await clamd(noop);
    await Promise.all(open.splice(0).map((server) => new Promise((done) => server.close(done))));
    const error = await sendInstreamStream('127.0.0.1', port, pieces(10), opts(10)).catch(
      (caught: unknown) => caught,
    );
    expect(clamErrorCode(error)).toBe('ECONNREFUSED');
  });

  it('holds only a few pieces when clamd reads slowly (backpressure reaches the body)', async () => {
    let produced = 0;
    const { port } = await clamd((entry) => entry.socket.end('stream: OK\0'));
    // A clamd that stops reading for a while: pause the socket before the first byte.
    const paused = createServer((socket) => {
      sockets.add(socket);
      socket.pause();
      setTimeout(() => socket.destroy(), 400);
      socket.on('error', noop);
    });
    open.push(paused);
    await new Promise<void>((resolve) => paused.listen(0, '127.0.0.1', resolve));
    const pausedPort = (paused.address() as AddressInfo).port;
    async function* many(): AsyncGenerator<Buffer> {
      for (let index = 0; index < 2_000; index += 1) {
        produced += 1;
        yield Buffer.alloc(1_048_576);
      }
    }
    void port;
    await sendInstreamStream(
      '127.0.0.1',
      pausedPort,
      many(),
      opts(2_000 * 1_048_576, { frameBytes: 262_144 }),
    ).catch(noop);
    // 2,000 MiB were on offer; socket buffers take a few MiB, not hundreds.
    expect(produced).toBeLessThan(200);
  });

  describe('the verdict wait is bounded by the deadline only, not by the 30 s of the small-file scan', () => {
    it('a clamd silent for 35 s after the end of the body still answers in time', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { port, seen } = await clamd(noop);
      const abort = new AbortController();
      const deadline = setTimeout(
        () => abort.abort(new ClamavSocketError('ETIMEDOUT', 'deadline')),
        600_000,
      );
      const pending = sendInstreamStream(
        '127.0.0.1',
        port,
        pieces(500),
        opts(500, { signal: abort.signal, idleMs: 60_000 }),
      );
      await vi.waitFor(() => expect(seen[0]?.terminated).toBe(true), {
        timeout: 2_000,
        interval: 5,
      });
      await vi.advanceTimersByTimeAsync(35_000);
      seen[0]?.socket.end('stream: OK\0');
      await expect(pending).resolves.toBe('stream: OK');
      clearTimeout(deadline);
    });

    it('a clamd that never answers is cut at the deadline, with the signal reason', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { port, seen } = await clamd(noop);
      const abort = new AbortController();
      setTimeout(() => abort.abort(new ClamavSocketError('ETIMEDOUT', 'deadline')), 600_000);
      const pending = sendInstreamStream(
        '127.0.0.1',
        port,
        pieces(500),
        opts(500, { signal: abort.signal, idleMs: 60_000 }),
      );
      const outcome = pending.catch((caught: unknown) => caught);
      await vi.waitFor(() => expect(seen[0]?.terminated).toBe(true), {
        timeout: 2_000,
        interval: 5,
      });
      await vi.advanceTimersByTimeAsync(599_000);
      expect(seen[0]?.closed).toBe(false);
      await vi.advanceTimersByTimeAsync(1_500);
      expect(clamErrorCode(await outcome)).toBe('ETIMEDOUT');
      await vi.waitFor(() => expect(seen[0]?.closed).toBe(true), { timeout: 2_000, interval: 5 });
    });
  });
});
