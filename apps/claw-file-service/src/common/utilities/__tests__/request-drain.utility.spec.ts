import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { drainRequestBody } from '../request-drain.utility';

describe('drainRequestBody', () => {
  it('reads the whole body and drops it', async () => {
    let produced = 0;
    const body = Readable.from(
      (function* () {
        for (let index = 0; index < 50; index += 1) {
          produced += 1;
          yield Buffer.alloc(1_000);
        }
      })(),
    );
    await drainRequestBody(body, 1_000);
    expect(produced).toBe(50);
    expect(body.readableEnded).toBe(true);
  });

  it('ends quietly when the sender leaves mid-body', async () => {
    const body = new Readable({ read() {} });
    body.push(Buffer.alloc(10));
    setTimeout(() => body.destroy(new Error('aborted')), 20);
    await expect(drainRequestBody(body, 1_000)).resolves.toBeUndefined();
  });

  it('destroys a request whose sender stops for the idle time', async () => {
    const body = new Readable({ read() {} });
    body.push(Buffer.alloc(10));
    await expect(drainRequestBody(body, 40)).resolves.toBeUndefined();
    expect(body.destroyed).toBe(true);
  });
});
