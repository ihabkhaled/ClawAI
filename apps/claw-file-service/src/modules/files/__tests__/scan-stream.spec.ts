// ADR-262 addendum (2026-12-03): `POST /api/v1/internal/files/scan-stream`, the scan for a recording too big for
// the base64 scan route. The body is PIPED to clamd INSTREAM as it arrives: never held whole, never written to
// disk.
//
// This drives the REAL route over HTTP (the real controller, service token guard, exception filter, the body
// parser wiring `main.ts` uses, the real FileSecurityManager and ClamavClient) against a FAKE clamd on a real
// socket that parses the INSTREAM frames the way clamd does.

import { once } from 'node:events';
import { type ClientRequest, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { Logger } from '@nestjs/common';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { REQUEST_BODY_BUDGET_BYTES } from '../../../common/constants/whole-file-memory.constants';
import { applyBodyParsing } from '../../../common/utilities/body-parsing.utility';
import {
  requestBodyBudget,
  scanStreamSlots,
} from '../../../common/utilities/whole-file-memory-budget.utility';
import { ClamavClient } from '../../../infrastructure/clamav/clamav.client';
import { FilesInternalController } from '../controllers/files-internal.controller';
import { FilesScanStreamController } from '../controllers/files-scan-stream.controller';
import { FileSecurityManager } from '../managers/file-security.manager';
import { FilesService } from '../services/files.service';
import { ScanStreamService } from '../services/scan-stream.service';

const TOKEN = 'a-test-inter-service-token-that-is-long-enough';

const state = vi.hoisted(() => ({ clamPort: 0, cap: 50_000_000, deadline: 3_000 }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CLAMAV_ENABLED: true,
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: state.clamPort,
      INTER_SERVICE_AUTH_TOKEN: 'a-test-inter-service-token-that-is-long-enough',
    }),
  },
}));
// A stream scan waits 10 minutes for clamd and 60 s for a stalled sender; the test must not.
vi.mock('../../../common/constants/clamav.constants', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get CLAMAV_STREAM_DEADLINE_MS(): number {
    return state.deadline;
  },
  CLAMAV_STREAM_IDLE_TIMEOUT_MS: 700,
  CLAMAV_STREAM_CONNECT_TIMEOUT_MS: 500,
}));
vi.mock('../constants/scan-stream.constants', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    get SCAN_STREAM_MAX_BYTES(): number {
      return state.cap;
    },
  };
});

// ---- the fake clamd ---------------------------------------------------------------------------------------

type ClamMode = 'OK' | 'EICAR' | 'LIMITS' | 'SIZE_ERROR' | 'STALL' | 'EMPTY';
type ClamStream = { bytes: number; terminated: boolean; closed: boolean };

let clamMode: ClamMode = 'OK';
let clamServer: Server;
let clamStreams: ClamStream[] = [];
let openNow = 0;
let maxOpen = 0;
let stalled: Socket[] = [];
const sockets = new Set<Socket>();

const EICAR = Buffer.from(
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
  'latin1',
);
const EICAR_KEEP = EICAR.length - 1;

const serveClamd = (socket: Socket): void => {
  sockets.add(socket);
  openNow += 1;
  maxOpen = Math.max(maxOpen, openNow);
  const stream: ClamStream = { bytes: 0, terminated: false, closed: false };
  clamStreams.push(stream);
  let phase: 'command' | 'length' | 'data' = 'command';
  let pending: Buffer = Buffer.alloc(0);
  let remaining = 0;
  let tail: Buffer = Buffer.alloc(0);
  let eicarSeen = false;
  socket.on('close', () => {
    sockets.delete(socket);
    stream.closed = true;
    openNow -= 1;
  });
  socket.on('error', () => {
    // the peer left mid-stream
  });
  const record = (piece: Buffer): void => {
    stream.bytes += piece.length;
    if (clamMode === 'EICAR' && !eicarSeen) {
      const window = Buffer.concat([tail, piece]);
      eicarSeen = window.includes(EICAR);
      tail = window.subarray(Math.max(0, window.length - EICAR_KEEP));
    }
  };
  const answer = (): void => {
    stream.terminated = true;
    if (clamMode === 'STALL') {
      stalled.push(socket);
      return;
    }
    if (clamMode === 'EMPTY') {
      socket.end();
      return;
    }
    if (clamMode === 'LIMITS') {
      socket.end('stream: Heuristics.Limits.Exceeded FOUND\0');
      return;
    }
    socket.end(
      clamMode === 'EICAR' && eicarSeen ? 'stream: Eicar-Test-Signature FOUND\0' : 'stream: OK\0',
    );
  };
  socket.on('data', (chunk: Buffer) => {
    let buf = pending.length > 0 ? Buffer.concat([pending, chunk]) : chunk;
    pending = Buffer.alloc(0);
    while (buf.length > 0) {
      if (phase === 'command') {
        if (buf.length < 10) {
          pending = buf;
          return;
        }
        buf = buf.subarray(10);
        phase = 'length';
      } else if (phase === 'length') {
        if (buf.length < 4) {
          pending = buf;
          return;
        }
        remaining = buf.readUInt32BE(0);
        buf = buf.subarray(4);
        if (remaining === 0) {
          answer();
          return;
        }
        if (clamMode === 'SIZE_ERROR') {
          // Reply early and keep reading, as a clamd that does not reset the writes still in flight.
          socket.write('INSTREAM size limit exceeded. ERROR\0');
          setTimeout(() => socket.end(), 300);
          phase = 'data';
          continue;
        }
        phase = 'data';
      } else {
        const take = Math.min(remaining, buf.length);
        record(buf.subarray(0, take));
        remaining -= take;
        buf = buf.subarray(take);
        if (remaining === 0) {
          phase = 'length';
        }
      }
    }
  });
};

const startClamd = (): Promise<Server> =>
  new Promise((resolve) => {
    const server = createServer(serveClamd);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });

const closedPort = async (): Promise<number> => {
  const server = await startClamd();
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
};

// ---- the app ----------------------------------------------------------------------------------------------

const scanBytes = vi.fn();
let app: NestExpressApplication;
let appPort = 0;
let deadPort = 0;

beforeAll(async () => {
  clamServer = await startClamd();
  state.clamPort = (clamServer.address() as AddressInfo).port;
  deadPort = await closedPort();

  const security = new FileSecurityManager(new ClamavClient());
  const moduleRef = await Test.createTestingModule({
    controllers: [FilesScanStreamController, FilesInternalController],
    providers: [
      { provide: ScanStreamService, useValue: new ScanStreamService(security) },
      { provide: FilesService, useValue: { scanBytes } },
    ],
  })
    .useMocker(() => ({}))
    .compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  // The very wiring main.ts uses: admission, then the JSON parser.
  applyBodyParsing(app, requestBodyBudget);
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new GlobalExceptionFilter());
  await app.listen(0, '127.0.0.1');
  appPort = ((app.getHttpServer() as Server).address() as AddressInfo).port;
});

afterAll(async () => {
  await app.close();
  for (const socket of sockets) {
    socket.destroy();
  }
  await new Promise<void>((resolve) => clamServer.close(() => resolve()));
});

beforeEach(() => {
  clamMode = 'OK';
  clamStreams = [];
  stalled = [];
  openNow = 0;
  maxOpen = 0;
  state.clamPort = (clamServer.address() as AddressInfo).port;
  state.cap = 50_000_000;
  state.deadline = 3_000;
  scanBytes.mockReset();
  scanBytes.mockResolvedValue({ clean: true });
});

// ---- helpers ----------------------------------------------------------------------------------------------

const MP4_HEAD = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypmp42'),
  Buffer.alloc(16, 7),
]);
const WEBM_HEAD = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.from('webm'),
  Buffer.alloc(16, 7),
]);
const MP3_HEAD = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(40, 1)]);
const ONE_MIB_OF_ZEROS = Buffer.alloc(1_048_576);

async function* media(head: Buffer, total: number): AsyncGenerator<Buffer> {
  yield head;
  let left = total - head.length;
  while (left > 0) {
    const piece = left >= ONE_MIB_OF_ZEROS.length ? ONE_MIB_OF_ZEROS : Buffer.alloc(left);
    left -= piece.length;
    yield piece;
  }
}

type Hit = { status: number; body: Record<string, unknown>; headers: IncomingHttpHeaders };
type Call = {
  /** Sent as Content-Length (omitted when `chunked`). */
  size?: number;
  headers?: Record<string, string>;
  body: AsyncIterable<Buffer> | Buffer;
  path?: string;
  /** Leave the request open: the caller drives it. */
  handle?: (req: ClientRequest) => void;
};

const goodHeaders = (size: number, mediaClass = 'video'): Record<string, string> => ({
  authorization: `Service ${TOKEN}`,
  'content-type': 'application/octet-stream',
  'x-scan-size': String(size),
  'x-scan-media-class': mediaClass,
});

const send = (call: Call): Promise<Hit> =>
  new Promise((resolve, reject) => {
    const headers: Record<string, string | number> = { ...call.headers };
    if (call.size !== undefined) {
      headers['content-length'] = call.size;
    }
    const req = httpRequest({
      host: '127.0.0.1',
      port: appPort,
      method: 'POST',
      path: call.path ?? '/api/v1/internal/files/scan-stream',
      headers,
      agent: false,
    });
    let answered = false;
    req.on('response', (res) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part));
      res.on('end', () => {
        answered = true;
        const text = Buffer.concat(parts).toString('utf8');
        resolve({
          status: res.statusCode ?? 0,
          body: text.length > 0 ? (JSON.parse(text) as Record<string, unknown>) : {},
          headers: res.headers,
        });
      });
    });
    req.on('error', (error) => {
      if (!answered) {
        reject(error);
      }
    });
    if (call.handle !== undefined) {
      call.handle(req);
      return;
    }
    void (async () => {
      try {
        if (Buffer.isBuffer(call.body)) {
          req.end(call.body);
          return;
        }
        for await (const piece of call.body) {
          if (!req.write(piece)) {
            await once(req, 'drain');
          }
        }
        req.end();
      } catch {
        // the server answered before the end of the body and closed the connection
      }
    })();
  });

const scanOf = (
  body: Buffer,
  mediaClass = 'video',
  extra: Record<string, string> = {},
): Promise<Hit> =>
  send({ size: body.length, headers: { ...goodHeaders(body.length, mediaClass), ...extra }, body });

const eventually = async (check: () => boolean, ms = 3_000): Promise<void> => {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) {
      throw new Error('condition not reached in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const clean200 = (hit: Hit): void => {
  expect(hit.status).toBe(200);
  expect(hit.body).toEqual({ clean: true });
};

// ---- the contract -----------------------------------------------------------------------------------------

describe('POST /internal/files/scan-stream: verdicts', () => {
  it('a clean video stream is 200 { clean: true }, and clamd gets exactly the bytes sent, once', async () => {
    const body = Buffer.concat([MP4_HEAD, Buffer.alloc(300_000, 9)]);
    clean200(await scanOf(body));
    expect(clamStreams).toHaveLength(1);
    expect(clamStreams[0]).toMatchObject({ bytes: body.length, terminated: true });
    expect(scanStreamSlots.active).toBe(0);
  });

  it('takes audio too: an MP3 as audio, a WebM as video', async () => {
    clean200(await scanOf(Buffer.concat([MP3_HEAD, Buffer.alloc(1_000, 3)]), 'audio'));
    clean200(await scanOf(Buffer.concat([WEBM_HEAD, Buffer.alloc(1_000, 3)]), 'video'));
  });

  it('a recording smaller than the head the check reads is still scanned whole', async () => {
    clean200(await scanOf(MP4_HEAD));
    expect(clamStreams[0]?.bytes).toBe(MP4_HEAD.length);
  });

  it('refuses the EICAR test string inside a recording (built from halves), 422 with reasonCodes, no signature leaked', async () => {
    clamMode = 'EICAR';
    const body = Buffer.concat([
      MP4_HEAD,
      Buffer.alloc(200_000, 5),
      EICAR,
      Buffer.alloc(200_000, 5),
    ]);
    const hit = await scanOf(body);
    expect(hit.status).toBe(422);
    expect(hit.body['code']).toBe('FILE_SECURITY_CHECK_FAILED');
    expect(hit.body['reasonCodes']).toEqual(['antivirus_scan']);
    expect(JSON.stringify(hit.body)).not.toMatch(/eicar/i);
  });

  it('a clamd that has no EICAR in the stream passes the same bytes (the control)', async () => {
    clamMode = 'EICAR';
    clean200(await scanOf(Buffer.concat([MP4_HEAD, Buffer.alloc(200_000, 5)])));
  });

  it('Limits.Exceeded is refused: not OK, and the signature is not in the answer', async () => {
    clamMode = 'LIMITS';
    const hit = await scanOf(Buffer.concat([MP4_HEAD, Buffer.alloc(1_000, 5)]));
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(['antivirus_scan']);
    expect(JSON.stringify(hit.body)).not.toMatch(/limits|exceeded|heuristics/i);
  });

  it('clamd answering "size limit exceeded" before the end is refused as an unexpected reply, not as infected', async () => {
    clamMode = 'SIZE_ERROR';
    const hit = await scanOf(Buffer.concat([MP4_HEAD, Buffer.alloc(2_000_000, 5)]));
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(['antivirus_unexpected_response']);
  });

  it('clamd down: 503 ANTIVIRUS_UNAVAILABLE with its reason code, nothing hangs', async () => {
    state.clamPort = deadPort;
    const hit = await scanOf(Buffer.concat([MP4_HEAD, Buffer.alloc(1_000, 5)]));
    expect(hit.status).toBe(503);
    expect(hit.body['code']).toBe('ANTIVIRUS_UNAVAILABLE');
    expect(hit.body['reasonCodes']).toEqual(['antivirus_unavailable']);
    expect(scanStreamSlots.active).toBe(0);
  });

  it('never replays: clamd closing without a verdict is ONE connection and a 503, not a retry', async () => {
    clamMode = 'EMPTY';
    const hit = await scanOf(Buffer.concat([MP4_HEAD, Buffer.alloc(1_000, 5)]));
    expect(hit.status).toBe(503);
    expect(hit.body['code']).toBe('ANTIVIRUS_UNAVAILABLE');
    expect(clamStreams).toHaveLength(1);
  });

  it('a clamd that never answers ends at the deadline with a 503, and its socket is closed', async () => {
    clamMode = 'STALL';
    const started = Date.now();
    const hit = await scanOf(Buffer.concat([MP4_HEAD, Buffer.alloc(1_000, 5)]));
    expect(hit.status).toBe(503);
    expect(hit.body['code']).toBe('ANTIVIRUS_UNAVAILABLE');
    expect(Date.now() - started).toBeGreaterThanOrEqual(2_500);
    await eventually(() => clamStreams[0]?.closed === true);
    expect(scanStreamSlots.active).toBe(0);
  });
});

describe('POST /internal/files/scan-stream: what the first bytes say', () => {
  it('refuses a body that is not a video container: 422 magic_bytes, and clamd is never contacted', async () => {
    const hit = await scanOf(Buffer.from('MZ-this-is-a-program-not-a-recording'.repeat(10)));
    expect(hit.status).toBe(422);
    expect(hit.body['code']).toBe('FILE_SECURITY_CHECK_FAILED');
    expect(hit.body['reasonCodes']).toEqual(
      expect.arrayContaining(['magic_bytes', 'mime_magic_mismatch']),
    );
    expect(clamStreams).toHaveLength(0);
  });

  it('a refusal decided from the first bytes still reaches a sender that is writing 20 MB (the rest is read and dropped)', async () => {
    const total = 20_000_000;
    const hit = await send({
      size: total,
      headers: goodHeaders(total),
      body: media(Buffer.from('MZ-a-program-not-a-recording'), total),
    });
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(expect.arrayContaining(['magic_bytes']));
    expect(clamStreams).toHaveLength(0);
    await eventually(() => scanStreamSlots.active === 0);
  });

  it('refuses a ZIP that is declared as a recording, with the archive reason too', async () => {
    const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(300, 1)]);
    const hit = await scanOf(zip);
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(
      expect.arrayContaining(['magic_bytes', 'zip_bomb_detection', 'archive_not_allowed']),
    );
    expect(clamStreams).toHaveLength(0);
  });

  it('judges the class it was told: an MP3 declared as video is not a video container', async () => {
    const hit = await scanOf(Buffer.concat([MP3_HEAD, Buffer.alloc(100, 1)]), 'video');
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(expect.arrayContaining(['magic_bytes']));
  });
});

// Recordings that are not ISO base media, WebM or AVI (2026-12-03 regression): the first bytes ffmpeg writes.
const TS_HEAD = Buffer.alloc(188 * 8, 0xff);
for (let packet = 0; packet < 8; packet += 1) {
  Buffer.from([0x47, 0x40, 0x11, 0x10]).copy(TS_HEAD, 188 * packet);
}
const FLV_HEAD = Buffer.from([0x46, 0x4c, 0x56, 0x01, 0x05, 0, 0, 0, 0x09, 0, 0, 0, 0]);
const MOV_WIDE_HEAD = Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from('wide')]);

describe('POST /internal/files/scan-stream: transport stream, FLV and old QuickTime recordings', () => {
  const recordings: readonly (readonly [string, Buffer])[] = [
    ['MPEG-TS', TS_HEAD],
    ['FLV', FLV_HEAD],
    ['QuickTime without ftyp', MOV_WIDE_HEAD],
  ];

  it.each(recordings)(
    'a clean %s recording is 200 and reaches clamd whole',
    async (_name, head) => {
      for (const mediaClass of ['video', 'audio']) {
        clamStreams = [];
        const body = Buffer.concat([head, Buffer.alloc(100_000, 9)]);
        clean200(await scanOf(body, mediaClass));
        expect(clamStreams[0]).toMatchObject({ bytes: body.length, terminated: true });
      }
    },
  );

  it.each(recordings)('an EICAR-carrying %s recording is still refused', async (_name, head) => {
    clamMode = 'EICAR';
    const hit = await scanOf(Buffer.concat([head, Buffer.alloc(100_000, 5), EICAR]));
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(['antivirus_scan']);
  });

  it('a QuickTime atom that claims more than the declared size is refused before clamd', async () => {
    const body = Buffer.concat([
      Buffer.from([0x7f, 0, 0, 0]),
      Buffer.from('mdat'),
      Buffer.alloc(64),
    ]);
    const hit = await scanOf(body);
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(expect.arrayContaining(['magic_bytes']));
    expect(clamStreams).toHaveLength(0);
  });
});

describe('POST /internal/files/scan-stream: the declared size', () => {
  const body = Buffer.concat([MP4_HEAD, Buffer.alloc(1_000, 5)]);
  const bad = (hit: Hit, code: string): void => {
    expect(hit.status).toBe(400);
    expect(hit.body['code']).toBe(code);
    expect(clamStreams).toHaveLength(0);
  };

  it('refuses a missing x-scan-size', async () => {
    const headers = goodHeaders(body.length);
    delete headers['x-scan-size'];
    bad(await send({ size: body.length, headers, body }), 'SCAN_STREAM_INVALID_REQUEST');
  });

  it('refuses an x-scan-size that is not a whole number', async () => {
    for (const value of ['abc', '-5', '1e3', '12.5', '', '0x10']) {
      bad(
        await send({
          size: body.length,
          headers: { ...goodHeaders(0), 'x-scan-size': value },
          body,
        }),
        'SCAN_STREAM_INVALID_REQUEST',
      );
    }
  });

  it('refuses an x-scan-size that differs from Content-Length', async () => {
    bad(
      await send({
        size: body.length,
        headers: { ...goodHeaders(0), 'x-scan-size': String(body.length + 1) },
        body,
      }),
      'SCAN_STREAM_SIZE_MISMATCH',
    );
  });

  it('refuses a body with no Content-Length (chunked)', async () => {
    bad(
      await send({
        headers: goodHeaders(body.length),
        body: (async function* () {
          yield body;
        })(),
      }),
      'SCAN_STREAM_INVALID_REQUEST',
    );
  });

  it('refuses an empty body', async () => {
    bad(
      await send({ size: 0, headers: goodHeaders(0), body: Buffer.alloc(0) }),
      'SCAN_STREAM_INVALID_REQUEST',
    );
  });

  it('refuses a missing or unknown media class', async () => {
    for (const value of [undefined, 'image', 'VIDEO', 'video,audio', '']) {
      const headers = goodHeaders(body.length);
      if (value === undefined) {
        delete headers['x-scan-media-class'];
      } else {
        headers['x-scan-media-class'] = value;
      }
      bad(await send({ size: body.length, headers, body }), 'SCAN_STREAM_INVALID_REQUEST');
    }
  });

  it('refuses a content type that is not application/octet-stream', async () => {
    for (const value of ['application/json', 'text/plain', 'video/mp4']) {
      bad(
        await send({
          size: body.length,
          headers: { ...goodHeaders(body.length), 'content-type': value },
          body,
        }),
        'SCAN_STREAM_INVALID_REQUEST',
      );
    }
  });

  it('accepts the content type with a parameter', async () => {
    clean200(
      await send({
        size: body.length,
        headers: {
          ...goodHeaders(body.length),
          'content-type': 'application/octet-stream; charset=binary',
        },
        body,
      }),
    );
  });

  it('a body over the cap is 413 SCAN_PAYLOAD_TOO_LARGE from its headers alone: nothing read, clamd not contacted', async () => {
    state.cap = 1_000_000;
    const declared = 1_000_001;
    const hit = await send({
      size: declared,
      headers: goodHeaders(declared),
      body: Buffer.alloc(0),
      handle: (req) => {
        req.write(MP4_HEAD);
      },
    });
    expect(hit.status).toBe(413);
    expect(hit.body['code']).toBe('SCAN_PAYLOAD_TOO_LARGE');
    expect(clamStreams).toHaveLength(0);
  });

  it('takes exactly the cap', async () => {
    state.cap = body.length;
    clean200(await scanOf(body));
  });
});

describe('POST /internal/files/scan-stream: the service token', () => {
  it('is 401 without the token or with a wrong one, and reads nothing', async () => {
    const body = Buffer.concat([MP4_HEAD, Buffer.alloc(100, 1)]);
    for (const authorization of [undefined, 'Service nope', `Bearer ${TOKEN}`]) {
      const headers = goodHeaders(body.length);
      if (authorization === undefined) {
        delete headers['authorization'];
      } else {
        headers['authorization'] = authorization;
      }
      const hit = await send({ size: body.length, headers, body });
      expect(hit.status).toBe(401);
    }
    expect(clamStreams).toHaveLength(0);
  });
});

describe('POST /internal/files/scan-stream: memory stays bounded', () => {
  it('streams 800 MB through to clamd holding only a few pieces at a time, never the file', async () => {
    const total = 800_000_000;
    state.cap = 900_000_000;
    state.deadline = 60_000;
    let sent = 0;
    let peakInFlight = 0;
    const counted = async function* (): AsyncGenerator<Buffer> {
      for await (const piece of media(MP4_HEAD, total)) {
        peakInFlight = Math.max(peakInFlight, sent - (clamStreams[0]?.bytes ?? 0));
        sent += piece.length;
        yield piece;
      }
    };
    const baseRss = process.memoryUsage().rss;
    let peakGrowth = 0;
    const sampler = setInterval(() => {
      peakGrowth = Math.max(peakGrowth, process.memoryUsage().rss - baseRss);
    }, 20);
    let hit: Hit;
    try {
      hit = await send({ size: total, headers: goodHeaders(total), body: counted() });
    } finally {
      clearInterval(sampler);
    }
    clean200(hit);
    expect(clamStreams[0]?.bytes).toBe(total);
    // The exact proof: bytes the sender has handed over that clamd has not received yet. Only socket buffers and a
    // few pieces fit between them, whatever the size of the file and whenever the garbage collector runs.
    expect(peakInFlight).toBeLessThan(32_000_000);
    // The coarse proof, for a copy kept on the side. Process growth also holds garbage not collected yet (90 to 175 MB
    // seen on GitHub), so this limit only has to stay far from the 800 MB a held file would take.
    expect(peakGrowth).toBeLessThan(400_000_000);
  }, 60_000);
});

describe('POST /internal/files/scan-stream: the sender leaves', () => {
  it('a client that disconnects mid-body aborts the clamd socket and frees the place', async () => {
    const declared = 5_000_000;
    const outcome = send({
      size: declared,
      headers: goodHeaders(declared),
      body: Buffer.alloc(0),
      handle: (req) => {
        req.write(MP4_HEAD);
        req.write(Buffer.alloc(200_000, 4));
        setTimeout(() => req.destroy(), 150);
      },
    });
    await expect(outcome).rejects.toThrow();
    await eventually(() => clamStreams[0]?.closed === true);
    expect(clamStreams[0]?.terminated).toBe(false);
    await eventually(() => scanStreamSlots.active === 0);
    clean200(await scanOf(Buffer.concat([MP4_HEAD, Buffer.alloc(100, 1)])));
  });

  it('a client that sends the head and then stalls is ended after the idle time, with the place freed', async () => {
    const declared = 5_000_000;
    const hit = await send({
      size: declared,
      headers: goodHeaders(declared),
      body: Buffer.alloc(0),
      handle: (req) => {
        req.write(MP4_HEAD);
      },
    });
    expect(hit.status).toBe(503);
    expect(hit.body['code']).toBe('ANTIVIRUS_UNAVAILABLE');
    await eventually(() => scanStreamSlots.active === 0);
  });

  it('a client that stalls before the head is complete is ended too', async () => {
    const declared = 5_000_000;
    const hit = await send({
      size: declared,
      headers: goodHeaders(declared),
      body: Buffer.alloc(0),
      handle: (req) => {
        req.write(MP4_HEAD.subarray(0, 6));
      },
    });
    expect(hit.status).toBe(503);
    expect(clamStreams).toHaveLength(0);
    await eventually(() => scanStreamSlots.active === 0);
  });
});

describe('POST /internal/files/scan-stream: at most two at once', () => {
  const small = Buffer.concat([MP4_HEAD, Buffer.alloc(1_000, 5)]);

  it('a third is 503 SCAN_BUSY with Retry-After, never queued; a place freed is taken again', async () => {
    clamMode = 'STALL';
    const first = scanOf(small);
    const second = scanOf(small);
    await eventually(() => stalled.length === 2);
    const busy = await scanOf(small);
    expect(busy.status).toBe(503);
    expect(busy.body['code']).toBe('SCAN_BUSY');
    expect(busy.headers['retry-after']).toBe('15');
    expect(clamStreams).toHaveLength(2);

    for (const socket of stalled) {
      socket.end('stream: OK\0');
    }
    clean200(await first);
    clean200(await second);
    await eventually(() => scanStreamSlots.active === 0);

    clamMode = 'OK';
    clean200(await scanOf(small));
  });

  it('with six sent together, clamd never has more than two open and the rest are SCAN_BUSY', async () => {
    clamMode = 'STALL';
    const all = Array.from({ length: 6 }, () => scanOf(small));
    await eventually(() => stalled.length === 2);
    const refused = await Promise.race([
      Promise.all(all.slice(2)).then(() => 'all-answered'),
      new Promise((resolve) => setTimeout(() => resolve('timeout'), 2_000)),
    ]);
    expect(refused).toBe('all-answered');
    for (const socket of stalled) {
      socket.end('stream: OK\0');
    }
    const hits = await Promise.all(all);
    const statuses = hits.map((hit) => hit.status).sort();
    expect(statuses.filter((status) => status === 200)).toHaveLength(2);
    expect(hits.filter((hit) => hit.body['code'] === 'SCAN_BUSY')).toHaveLength(4);
    expect(maxOpen).toBeLessThanOrEqual(2);
  });

  it('a request refused for its headers never takes a place', async () => {
    clamMode = 'STALL';
    const first = scanOf(small);
    const second = scanOf(small);
    await eventually(() => stalled.length === 2);
    const headers = goodHeaders(small.length);
    delete headers['x-scan-size'];
    const hit = await send({ size: small.length, headers, body: small });
    expect(hit.body['code']).toBe('SCAN_STREAM_INVALID_REQUEST');
    for (const socket of stalled) {
      socket.end('stream: OK\0');
    }
    await Promise.all([first, second]);
  });
});

describe('POST /internal/files/scan-stream: logs', () => {
  it('never carry a name, a byte of the body or a signature name, whatever the verdict', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((message: unknown) => {
        lines.push(String(message));
      });
    }
    const marked = Buffer.concat([
      MP4_HEAD,
      Buffer.from('jane-doe-passport'),
      Buffer.alloc(500, 5),
    ]);
    await scanOf(marked);
    clamMode = 'EICAR';
    await scanOf(Buffer.concat([MP4_HEAD, EICAR]));
    clamMode = 'LIMITS';
    await scanOf(marked);
    clamMode = 'SIZE_ERROR';
    await scanOf(marked);
    clamMode = 'OK';
    state.clamPort = deadPort;
    await scanOf(marked);
    await scanOf(Buffer.from('not a recording at all'.repeat(10)));
    vi.restoreAllMocks();
    const text = lines.join(' | ');
    expect(lines.length).toBeGreaterThan(0);
    expect(text).not.toMatch(/jane-doe/i);
    expect(text).not.toMatch(/eicar/i);
    expect(text).not.toMatch(/heuristics|limits\.exceeded/i);
    expect(text).not.toMatch(/127\.0\.0\.1/);
  });
});

describe('the body parsers', () => {
  it('the raw body bypasses the JSON parser and the request-body budget on this route only', async () => {
    // Every place of the request-body budget is held: an ordinary 9 MiB body would wait for one (up to 25 s).
    let release: () => void = () => {
      // replaced when the place is taken
    };
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    void requestBodyBudget.run(REQUEST_BODY_BUDGET_BYTES, () => held);
    try {
      const total = 9 * 1_048_576;
      const started = Date.now();
      const hit = await send({
        size: total,
        headers: goodHeaders(total),
        body: media(MP4_HEAD, total),
      });
      clean200(hit);
      expect(Date.now() - started).toBeLessThan(5_000);
    } finally {
      release();
    }
  });

  it("JSON sent to the stream route is not parsed: bad JSON gets the route's own 400, not the parser's", async () => {
    const hit = await send({
      size: 7,
      headers: { ...goodHeaders(7), 'content-type': 'application/json' },
      body: Buffer.from('{broken'),
    });
    expect(hit.status).toBe(400);
    expect(hit.body['code']).toBe('SCAN_STREAM_INVALID_REQUEST');
  });

  it("JSON routes still parse JSON (and bad JSON is still the parser's 400)", async () => {
    const good = JSON.stringify({
      filename: 'a.txt',
      mimeType: 'text/plain',
      contentBase64: 'aGk=',
    });
    const ok = await send({
      path: '/api/v1/internal/files/scan',
      size: Buffer.byteLength(good),
      headers: { authorization: `Service ${TOKEN}`, 'content-type': 'application/json' },
      body: Buffer.from(good),
    });
    expect(ok.status).toBe(200);
    expect(scanBytes).toHaveBeenCalledWith({
      filename: 'a.txt',
      mimeType: 'text/plain',
      contentBase64: 'aGk=',
    });

    const broken = await send({
      path: '/api/v1/internal/files/scan',
      size: 7,
      headers: { authorization: `Service ${TOKEN}`, 'content-type': 'application/json' },
      body: Buffer.from('{broken'),
    });
    expect(broken.status).toBe(400);
    expect(broken.body['code']).toBeUndefined();
  });

  it('a path that only looks like the stream route keeps the JSON parser', async () => {
    const hit = await send({
      path: '/api/v1/internal/files/scan-stream-not',
      size: 7,
      headers: { authorization: `Service ${TOKEN}`, 'content-type': 'application/json' },
      body: Buffer.from('{broken'),
    });
    // the parser answered before any route
    expect(hit.status).toBe(400);
    expect(hit.body['code']).toBeUndefined();
  });
});
