// 2026-11-30: the internal content route loaded a file's base64 column to answer. It now encodes
// the stored bytes as it sends them; what the reader gets must be exactly what it got before.

import { PassThrough, Readable } from 'node:stream';
import { type Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { sendJsonAndWait, sendJsonWithBase64Field } from '../streamed-json.utility';

type FakeResponse = PassThrough & {
  headers: Record<string, string>;
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  status: (code: number) => FakeResponse;
  json: (body: object) => FakeResponse;
  text: () => string;
};

const fakeResponse = (): FakeResponse => {
  const stream = new PassThrough() as FakeResponse;
  const received: Buffer[] = [];
  stream.on('data', (piece: Buffer) => received.push(piece));
  stream.headers = {};
  stream.statusCode = 0;
  stream.setHeader = (name, value) => {
    stream.headers[name] = value;
  };
  stream.status = (code) => {
    stream.statusCode = code;
    return stream;
  };
  stream.json = (body) => {
    stream.end(JSON.stringify(body));
    return stream;
  };
  stream.text = () => Buffer.concat(received).toString('utf8');
  return stream;
};

/** The bytes in pieces of `size`, so groups of three are split across pieces. */
const inPieces = (bytes: Buffer, size: number): Readable => {
  const pieces: Buffer[] = [];
  for (let at = 0; at < bytes.length; at += size) {
    pieces.push(bytes.subarray(at, at + size));
  }
  return Readable.from(pieces, { objectMode: false });
};

/** A source that gives `bytes` and then waits, as a stalled disk would. */
const idleAfter = (bytes: number): Readable => {
  const source = new Readable({
    read() {
      // Nothing more arrives.
    },
  });
  source.push(Buffer.alloc(bytes));
  return source;
};

const BYTES = Buffer.from(Array.from({ length: 10_007 }, (_, i) => (i * 31) % 256));
const PAYLOAD = {
  id: 'file-1',
  extractedText: 'quotes " slashes \\ lines\n and العربية 日本語  ',
  extractionError: null,
};

describe('sendJsonWithBase64Field', () => {
  it.each([1, 2, 3, 4, 5, 1000, 20_000])(
    'sends the same object as before when the file arrives in pieces of %i bytes',
    async (size) => {
      const res = fakeResponse();

      await sendJsonWithBase64Field(
        res as unknown as Response,
        PAYLOAD,
        'content',
        inPieces(BYTES, size),
        BYTES.length,
      );

      expect(JSON.parse(res.text())).toEqual({ ...PAYLOAD, content: BYTES.toString('base64') });
      expect(res.statusCode).toBe(200);
      expect(res.headers['Content-Type']).toBe('application/json; charset=utf-8');
      expect(Number(res.headers['Content-Length'])).toBe(Buffer.byteLength(res.text()));
    },
  );

  it.each([0, 1, 2, 3])('declares the exact length of a %i byte file', async (length) => {
    const res = fakeResponse();
    const bytes = BYTES.subarray(0, length);

    await sendJsonWithBase64Field(
      res as unknown as Response,
      {},
      'content',
      inPieces(bytes, 1),
      length,
    );

    expect(JSON.parse(res.text())).toEqual({ content: bytes.toString('base64') });
    expect(Number(res.headers['Content-Length'])).toBe(Buffer.byteLength(res.text()));
  });

  it('closes the file and does not fail the request when the reader leaves', async () => {
    const res = fakeResponse();
    const source = idleAfter(3000);
    setTimeout(() => res.destroy(), 20);

    await expect(
      sendJsonWithBase64Field(res as unknown as Response, PAYLOAD, 'content', source, 9000),
    ).resolves.toBeUndefined();
    expect(source.destroyed).toBe(true);
  });

  it('breaks the response when the file cannot be read to the end', async () => {
    const res = fakeResponse();
    const source = idleAfter(3000);
    setTimeout(() => source.destroy(new Error('EIO')), 20);

    await sendJsonWithBase64Field(res as unknown as Response, PAYLOAD, 'content', source, 9000);

    expect(res.destroyed).toBe(true);
    expect(() => JSON.parse(res.text()) as unknown).toThrow(SyntaxError);
  });
});

describe('sendJsonAndWait', () => {
  it('resolves only when the answer has been taken', async () => {
    const res = fakeResponse();
    const done = vi.fn();
    res.pause();
    res.removeAllListeners('data');
    const sending = sendJsonAndWait(res as unknown as Response, PAYLOAD).then(done);

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(done).not.toHaveBeenCalled();

    res.resume();
    await sending;
    expect(done).toHaveBeenCalled();
  });

  it('resolves when the reader leaves first', async () => {
    const res = fakeResponse();
    res.json = () => res;
    setTimeout(() => res.destroy(), 10);

    await expect(sendJsonAndWait(res as unknown as Response, PAYLOAD)).resolves.toBeUndefined();
  });
});
