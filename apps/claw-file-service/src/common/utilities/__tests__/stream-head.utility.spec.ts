import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE } from '../../constants/clamav.constants';
import { clamErrorCode } from '../clamav-scanner.utility';
import { readStreamHead } from '../stream-head.utility';

const pieces = (...sizes: number[]): AsyncIterable<Buffer> =>
  Readable.from(sizes.map((size, index) => Buffer.alloc(size, index + 1)));
const collect = async (chunks: AsyncIterable<Buffer>): Promise<Buffer> => {
  const parts: Buffer[] = [];
  for await (const piece of chunks) {
    parts.push(piece);
  }
  return Buffer.concat(parts);
};
const options = (): { idleMs: number; signal: AbortSignal } => ({
  idleMs: 200,
  signal: new AbortController().signal,
});

describe('readStreamHead', () => {
  it('returns the first bytes and a body that still starts with them, in order, unchanged', async () => {
    const { head, chunks } = await readStreamHead(pieces(10, 10, 10, 10), 25, options());
    expect(head.length).toBe(25);
    const all = await collect(chunks);
    expect(all.length).toBe(40);
    expect(all.subarray(0, 25).equals(head)).toBe(true);
    expect(all.subarray(10, 20).every((byte) => byte === 2)).toBe(true);
    expect(all.subarray(30).every((byte) => byte === 4)).toBe(true);
  });

  it('reads nothing past the pieces the head needs', async () => {
    let produced = 0;
    const source = Readable.from(
      (function* () {
        for (let index = 0; index < 1_000; index += 1) {
          produced += 1;
          yield Buffer.alloc(100);
        }
      })(),
      { highWaterMark: 1 },
    );
    await readStreamHead(source, 250, options());
    expect(produced).toBeLessThan(10);
  });

  it('a body shorter than the head is the head, and the iterable still yields it whole', async () => {
    const { head, chunks } = await readStreamHead(pieces(7), 100, options());
    expect(head.length).toBe(7);
    expect((await collect(chunks)).length).toBe(7);
  });

  it('a sender that leaves is the source-closed error', async () => {
    const body = new Readable({ read() {} });
    body.push(Buffer.alloc(5));
    setTimeout(() => body.destroy(new Error('aborted')), 20);
    const error = await readStreamHead(body, 100, options()).catch((caught: unknown) => caught);
    expect(clamErrorCode(error)).toBe(CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE);
  });

  it('a sender that goes quiet ends the read at the idle time', async () => {
    const body = new Readable({ read() {} });
    body.push(Buffer.alloc(5));
    const error = await readStreamHead(body, 100, { ...options(), idleMs: 40 }).catch(
      (caught: unknown) => caught,
    );
    expect(clamErrorCode(error)).toBe('ETIMEDOUT');
  });

  it('the signal ends the read with its own reason', async () => {
    const body = new Readable({ read() {} });
    const abort = new AbortController();
    setTimeout(() => abort.abort(new Error('deadline')), 20);
    await expect(
      readStreamHead(body, 100, { idleMs: 1_000, signal: abort.signal }),
    ).rejects.toThrow('deadline');
  });

  it('a signal that is already aborted reads nothing', async () => {
    const abort = new AbortController();
    abort.abort(new Error('already'));
    await expect(
      readStreamHead(pieces(10), 5, { idleMs: 1_000, signal: abort.signal }),
    ).rejects.toThrow('already');
  });
});
