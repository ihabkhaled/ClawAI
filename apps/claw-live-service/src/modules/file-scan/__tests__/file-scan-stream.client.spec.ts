/* eslint-disable security/detect-non-literal-fs-filename -- temp files created by the spec itself */
// The streaming scan of a recording (file-service POST /api/v1/internal/files/scan-stream, ADR-262 addendum): the
// contract on a real socket. Only 200 { clean: true } is CLEAN; a refusal is a refusal; everything else, an early
// answer and a socket that breaks while the file is being sent included, is NO verdict. The file is streamed from the
// disk with its Content-Length (never chunked) and is never held whole in memory.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';

import { FileScanMediaClass } from '../enums/file-scan-media-class.enum';
import { FileScanVerdict } from '../enums/file-scan-verdict.enum';
import { FileScanClient } from '../clients/file-scan.client';

const config = vi.hoisted(() => ({
  FILE_SERVICE_URL: 'http://127.0.0.1:1',
  INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(32),
}));
vi.mock('../../../app/config/app.config', () => ({ AppConfig: { get: () => config } }));
// A short idle limit, so the specs can show what it applies to without waiting a minute.
vi.mock('../constants/file-scan.constants', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  FILE_SCAN_STREAM_IDLE_MS: 300,
}));

type Seen = {
  headers: IncomingMessage['headers'];
  url: string | undefined;
  method: string | undefined;
  bytes: number;
};
type Behaviour = (request: IncomingMessage, response: ServerResponse, seen: Seen) => void;

let server: Server;
let directory: string;
let behave: Behaviour;
const seen: Seen[] = [];

const answer =
  (status: number, body: unknown, headers: Record<string, string> = {}): Behaviour =>
  (request, response, record) => {
    // Reads the whole body first, like file-service does for a verdict.
    request.on('data', (chunk: Buffer) => {
      record.bytes += chunk.length;
    });
    request.on('end', () => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(JSON.stringify(body));
    });
  };
/** Answers at once, without reading the body, and closes: what file-service does for a busy or refused request. */
const early =
  (status: number, body: unknown): Behaviour =>
  (_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
    response.end(JSON.stringify(body));
  };

beforeAll(async () => {
  server = createServer((request, response) => {
    const record: Seen = {
      headers: request.headers,
      url: request.url,
      method: request.method,
      bytes: 0,
    };
    seen.push(record);
    behave(request, response, record);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  config.FILE_SERVICE_URL = `http://127.0.0.1:${String((server.address() as { port: number }).port)}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});
beforeEach(async () => {
  seen.length = 0;
  behave = answer(200, { clean: true });
  directory = await mkdtemp(join(tmpdir(), 'live-stream-scan-'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

async function recording(bytes = 20_000): Promise<string> {
  const path = join(directory, 'media.mkv');
  await writeFile(path, Buffer.alloc(bytes, 7));
  return path;
}
const scan = async (path: string, mediaClass = FileScanMediaClass.VIDEO) =>
  new FileScanClient().streamScan(path, mediaClass);

describe('the request', () => {
  it('streams the file with Service auth, its Content-Length and the declared size, as octet-stream, never chunked, with no name', async () => {
    const path = await recording(123_456);
    await expect(scan(path)).resolves.toBe(FileScanVerdict.CLEAN);
    const [request] = seen;
    expect(request?.method).toBe('POST');
    expect(request?.url).toBe('/api/v1/internal/files/scan-stream');
    expect(request?.headers.authorization).toBe(`Service ${'x'.repeat(32)}`);
    expect(request?.headers['content-type']).toBe('application/octet-stream');
    expect(request?.headers['content-length']).toBe('123456');
    expect(request?.headers['x-scan-size']).toBe('123456');
    expect(request?.headers['x-scan-media-class']).toBe('video');
    expect(request?.headers['transfer-encoding']).toBeUndefined();
    expect(Object.keys(request?.headers ?? {}).join(',')).not.toMatch(/name|disposition/iu);
    expect(request?.bytes).toBe(123_456);
  });

  it('declares the audio class when asked', async () => {
    await scan(await recording(), FileScanMediaClass.AUDIO);
    expect(seen[0]?.headers['x-scan-media-class']).toBe('audio');
  });
});

describe('the answers', () => {
  it('200 { clean: true } is the only pass', async () => {
    await expect(scan(await recording())).resolves.toBe(FileScanVerdict.CLEAN);
  });

  it.each([
    [
      '422 FILE_SECURITY_CHECK_FAILED',
      422,
      { errorCode: 'FILE_SECURITY_CHECK_FAILED', reasonCodes: ['antivirus_scan'] },
    ],
    ['422 for a class that does not match', 422, { reasonCodes: ['mime_magic_mismatch'] }],
    [
      '413 SCAN_PAYLOAD_TOO_LARGE (permanent for these bytes)',
      413,
      { errorCode: 'SCAN_PAYLOAD_TOO_LARGE' },
    ],
    [
      '400 SCAN_STREAM_SIZE_MISMATCH (a bug of ours: not retried)',
      400,
      { errorCode: 'SCAN_STREAM_SIZE_MISMATCH' },
    ],
    ['400 SCAN_STREAM_INVALID_REQUEST', 400, { errorCode: 'SCAN_STREAM_INVALID_REQUEST' }],
  ])('%s is a refusal', async (_name, status, body) => {
    behave = answer(status, body);
    await expect(scan(await recording())).resolves.toBe(FileScanVerdict.REJECTED);
  });

  it('a 200 that says clean:false is a refusal', async () => {
    behave = answer(200, { clean: false });
    await expect(scan(await recording())).resolves.toBe(FileScanVerdict.REJECTED);
  });

  it.each([
    ['503 SCAN_BUSY', () => answer(503, { errorCode: 'SCAN_BUSY' }, { 'retry-after': '15' })],
    ['503 ANTIVIRUS_UNAVAILABLE', () => answer(503, { errorCode: 'ANTIVIRUS_UNAVAILABLE' })],
    ['a 500', () => answer(500, {})],
    ['a 401 (a wrong service token)', () => answer(401, {})],
    ['a 404 (an older file-service without the route)', () => answer(404, {})],
    ['a 200 with no body', () => answer(200, undefined)],
    ['a 200 that is not a verdict', () => answer(200, { fine: 'probably' })],
    ['a 200 with clean as a string', () => answer(200, { clean: 'true' })],
  ])('%s is NO verdict, never a pass', async (_name, make) => {
    behave = make();
    await expect(scan(await recording())).resolves.toBe(FileScanVerdict.UNAVAILABLE);
  });
});

describe('a transport that breaks', () => {
  it('an early 503 with the connection closed while the file is still being sent is no verdict', async () => {
    behave = early(503, { errorCode: 'SCAN_BUSY' });
    await expect(scan(await recording(30_000_000 / 3))).resolves.toBe(FileScanVerdict.UNAVAILABLE);
  });

  // A race between the early 422 and the connection reset: the answer is read (a refusal) or the reset wins (no
  // verdict, asked again). Which one depends on timing, so both are allowed. Never a pass.
  it('an early refusal whose connection is reset is a refusal or no verdict, never a pass', async () => {
    behave = early(422, { errorCode: 'FILE_SECURITY_CHECK_FAILED' });
    const verdict = await scan(await recording(10_000_000));
    expect([FileScanVerdict.REJECTED, FileScanVerdict.UNAVAILABLE]).toContain(verdict);
  });

  it('waits for the verdict past the idle limit once every byte is sent (the scanner is silent while it scans)', async () => {
    behave = (request, response) => {
      request.resume();
      request.on('end', () => {
        setTimeout(() => {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ clean: true }));
        }, 900);
      });
    };
    await expect(scan(await recording())).resolves.toBe(FileScanVerdict.CLEAN);
  });

  it('still gives up on a receiver that stops taking bytes: no verdict', async () => {
    behave = (request) => {
      request.pause();
    };
    await expect(scan(await recording(64 * 1024 * 1024))).resolves.toBe(
      FileScanVerdict.UNAVAILABLE,
    );
  });

  it('a socket destroyed with no answer is no verdict', async () => {
    behave = (request) => {
      request.socket.destroy();
    };
    await expect(scan(await recording(5_000_000))).resolves.toBe(FileScanVerdict.UNAVAILABLE);
  });

  it('nothing listening is no verdict', async () => {
    const original = config.FILE_SERVICE_URL;
    config.FILE_SERVICE_URL = 'http://127.0.0.1:1';
    try {
      await expect(scan(await recording())).resolves.toBe(FileScanVerdict.UNAVAILABLE);
    } finally {
      config.FILE_SERVICE_URL = original;
    }
  });

  it('a file that is gone, or not a regular file, is no verdict and sends nothing', async () => {
    await expect(scan(join(directory, 'gone.mkv'))).resolves.toBe(FileScanVerdict.UNAVAILABLE);
    await expect(scan(directory)).resolves.toBe(FileScanVerdict.UNAVAILABLE);
    expect(seen).toHaveLength(0);
  });

  it('a file that is empty is not sent', async () => {
    const path = join(directory, 'empty.mkv');
    await writeFile(path, '');
    await expect(scan(path)).resolves.toBe(FileScanVerdict.UNAVAILABLE);
    expect(seen).toHaveLength(0);
  });

  it('logs a category only, once: no host, no path, no reason code', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    behave = answer(503, { errorCode: 'SCAN_BUSY' });
    const client = new FileScanClient();
    const path = await recording();
    await client.streamScan(path, FileScanMediaClass.VIDEO);
    await client.streamScan(path, FileScanMediaClass.VIDEO);
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).not.toMatch(/127\.0\.0\.1|live-stream-scan|media\.mkv|SCAN_BUSY/iu);
  });
});

describe('memory', () => {
  it('streams 400 MB without holding it: memory grows by far less than the file', async () => {
    const size = 400 * 1024 * 1024;
    const path = join(directory, 'big.mkv');
    await writeFile(path, '');
    await truncate(path, size);
    behave = (request, response, record) => {
      request.on('data', (chunk: Buffer) => {
        record.bytes += chunk.length;
      });
      request.on('end', () => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ clean: true }));
      });
    };
    let peak = 0;
    const base = process.memoryUsage().arrayBuffers + process.memoryUsage().heapUsed;
    const timer = setInterval(() => {
      const now = process.memoryUsage();
      peak = Math.max(peak, now.arrayBuffers + now.heapUsed - base);
    }, 5);
    try {
      await expect(scan(path)).resolves.toBe(FileScanVerdict.CLEAN);
    } finally {
      clearInterval(timer);
    }
    expect(seen[0]?.bytes).toBe(size);
    // A buffered file would add 400 MB; the garbage of the fake server in the same process is about 80 MB.
    expect(peak).toBeLessThan(160 * 1024 * 1024);
  }, 180_000);
});
