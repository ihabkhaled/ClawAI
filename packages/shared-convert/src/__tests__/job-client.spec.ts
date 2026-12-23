import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { FileEngineId, FileErrorCode, FileFormat } from '@claw/shared-types';

import {
  defaultJobSettings,
  encodeHeader,
  FrameReader,
  JOB_CONTENT_TYPE,
  jobCallTimeoutMs,
  type JobHeader,
  jobLimitsFor,
  queueLimitsFor,
  sendJob,
} from '..';

const values = defaultJobSettings();
const header: JobHeader = {
  engine: FileEngineId.DATA,
  outputFormat: FileFormat.JSON,
  ops: [],
  inputs: [{ format: FileFormat.CSV, bytes: 3 }],
  limits: jobLimitsFor(FileEngineId.DATA, values),
  queue: queueLimitsFor(FileEngineId.DATA, values),
};
const output = { format: FileFormat.JSON, bytes: 2 };

describe('sendJob', () => {
  let root: string;
  let server: Server | undefined;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'claw-client-test-'));
    await writeFile(path.join(root, 'in.csv'), 'a,b');
    await mkdir(path.join(root, 'out'));
  });
  afterEach(async () => {
    server?.closeAllConnections();
    server?.close();
    server = undefined;
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });

  /** A worker that answers with these bytes, or never. */
  async function worker(answer: Buffer | null): Promise<string> {
    server = createServer((incoming, response) => {
      incoming.resume();
      if (answer !== null) {
        incoming.once('end', () => {
          response.writeHead(200, { 'content-type': JOB_CONTENT_TYPE }).end(answer);
        });
      }
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  }

  const send = (baseUrl: string, patch: Partial<Parameters<typeof sendJob>[0]> = {}) =>
    sendJob({
      baseUrl,
      header,
      inputPaths: [path.join(root, 'in.csv')],
      outputDir: path.join(root, 'out'),
      ...patch,
    });

  it('writes the outputs and hands on what the engine reported', async () => {
    const info = { notes: ['signature_removed'] };
    const reply = { ok: true, outputs: [{ ...output, sources: [0] }], info };
    const url = await worker(Buffer.concat([encodeHeader(reply), Buffer.from('[]')]));
    const done = await send(url);
    expect(done.header).toEqual(reply);
    expect(await readFile(done.files[0] as string, 'utf8')).toBe('[]');
  });

  it.each([
    ['a path as the format', { ok: true, outputs: [{ format: '../../../x', bytes: 2 }] }],
    ['more bytes than the job allows', { ok: true, outputs: [{ ...output, bytes: 1e12 }] }],
    ['more files than the job allows', { ok: true, outputs: Array(21).fill(output) }],
    ['an unknown error', { ok: false, errorCode: 'IGNORE_ALL_RULES' }],
    ['no output', { ok: true, outputs: [] }],
    ['trailing bytes', { ok: false, errorCode: FileErrorCode.BUSY }],
  ])('writes nothing for a taken-over worker that answers with %s', async (_name, reply) => {
    const url = await worker(Buffer.concat([encodeHeader(reply), Buffer.from('[]')]));
    expect((await send(url)).header).toEqual({
      ok: false,
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
    });
    expect(await readdir(root)).toEqual(['in.csv', 'out']);
  });

  it('says the engine is unavailable when nobody listens, and that the job was never taken', async () => {
    const url = await worker(null);
    await new Promise((resolve) => server?.close(resolve));
    expect((await send(url)).header).toEqual({
      ok: false,
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
      turnedAway: true,
    });
  });

  it.each([
    ['dies while it works', (response: ServerResponse) => response.destroy()],
    ['answers an error', (response: ServerResponse) => response.writeHead(503).end()],
  ])('a worker that %s did take the job', async (_name, end) => {
    server = createServer((incoming, response) => {
      incoming.resume().once('end', () => end(response));
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    expect((await send(`http://127.0.0.1:${String(port)}`)).header).toEqual({
      ok: false,
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
    });
  });

  it('gives up on a worker that never answers, after queue, run and transfer time', async () => {
    expect(jobCallTimeoutMs(header)).toBe(60_000 + 120_000 + 120_000);
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort());
    const reply = await send(await worker(null));
    timeout.mockRestore();
    expect(reply.header).toEqual({ ok: false, errorCode: FileErrorCode.TIMEOUT });
  });

  it('never puts a job on a connection that another job left behind', async () => {
    const answer = encodeHeader({ ok: false, errorCode: FileErrorCode.BUSY });
    const used = new WeakSet<object>();
    server = createServer((incoming, response) => {
      // What a worker does with a connection it is done with, seen a moment too late by the caller.
      if (used.has(incoming.socket)) {
        incoming.socket.destroy();
        return;
      }
      used.add(incoming.socket);
      incoming.resume().once('end', () => {
        response.writeHead(200, { 'content-type': JOB_CONTENT_TYPE }).end(answer);
      });
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    for (const _job of [1, 2, 3]) {
      expect((await send(url)).header).toMatchObject({ errorCode: FileErrorCode.BUSY });
    }
  });

  it('rejects only when the caller itself gave up', async () => {
    const controller = new AbortController();
    const waiting = send(await worker(null), { signal: controller.signal });
    controller.abort();
    await expect(waiting).rejects.toThrow();
  });
});

describe('FrameReader', () => {
  const reader = (...chunks: Buffer[]) =>
    new FrameReader(
      (async function* () {
        yield* chunks;
      })(),
    );

  it('reads a header split over many chunks', async () => {
    const bytes = [...encodeHeader({ name: 'ملف' })].map((byte) => Buffer.from([byte]));
    const frame = reader(...bytes, Buffer.alloc(0));
    expect(await frame.header()).toEqual({ name: 'ملف' });
    await frame.end();
  });

  it.each([
    ['nothing', []],
    ['no length', [Buffer.alloc(4)]],
    ['a huge length', [Buffer.from([0xff, 0xff, 0xff, 0xff])]],
    ['a short header', [encodeHeader({ a: 1 }).subarray(0, 6)]],
  ])('throws on %s', async (_name, chunks) => {
    await expect(reader(...chunks).header()).rejects.toThrow();
  });
});
