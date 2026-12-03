// POST /live/sessions/:id/audio over HTTP with the scan (audit gap G6, owner order 2026-12-03): the real controller,
// raw `audio/wav` parser, service, guard and file-service client, against a fake file-service on a real HTTP
// socket. Only the database, Redis and the access check are fakes. An infected chunk and a scanner that gives no
// verdict are both refused, and in neither case is anything queued for the run; a chunk that is not a WAV never
// reaches the scanner at all. The security cases of rule 69 go through the real route.

import { createServer, type IncomingMessage, type Server } from 'node:http';

import { type CanActivate, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { raw } from 'express';

import { LiveCapability, LiveSessionState } from '../../../../generated/prisma';
import { FileScanClient } from '../../../file-scan/clients/file-scan.client';
import { LiveMediaGuardService } from '../../../file-scan/services/live-media-guard.service';
import { pcmToWav } from '../../../processing/utilities/wav.utility';
import {
  LIVE_CAPTURE_BODY_LIMIT,
  LIVE_CAPTURE_CONTENT_TYPE,
} from '../../constants/live-capture.constants';
import { LiveCaptureController } from '../../controllers/live-capture.controller';
import { LiveCaptureManager } from '../../managers/live-capture.manager';
import { LiveCaptureRepository } from '../../repositories/live-capture.repository';
import { LiveAccessService } from '../../../access/services/live-access.service';
import { LiveCaptureService } from '../live-capture.service';

const config = vi.hoisted(() => ({
  FILE_SERVICE_URL: 'http://127.0.0.1:1',
  INTER_SERVICE_AUTH_TOKEN: 'x'.repeat(32),
}));
vi.mock('../../../../app/config/app.config', () => ({ AppConfig: { get: () => config } }));

class HeaderUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: { id: string } }>();
    request.user = { id: 'u1' };
    return true;
  }
}

type Mode = 'clean' | 'infected' | 'down' | 'broken' | 'not-a-verdict';
let mode: Mode = 'clean';
const scans: Array<{ authorization: string | undefined; body: Record<string, unknown> }> = [];
const events: string[] = [];
const queue: unknown[] = [];

let fileService: Server;
let app: INestApplication;
let base = '';

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const parts: Buffer[] = [];
    request.on('data', (part: Buffer) => parts.push(part));
    request.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
  });
}

beforeAll(async () => {
  fileService = createServer((request, response) => {
    void readBody(request).then((text) => {
      events.push('scan');
      scans.push({
        authorization: request.headers.authorization,
        body: JSON.parse(text) as Record<string, unknown>,
      });
      if (mode === 'broken') {
        request.socket.destroy();
        return;
      }
      const answer: Record<Exclude<Mode, 'broken'>, [number, unknown]> = {
        clean: [200, { clean: true }],
        infected: [422, { reasons: ['antivirus_scan: Eicar-Test-Signature'] }],
        down: [503, { errorCode: 'ANTIVIRUS_UNAVAILABLE' }],
        'not-a-verdict': [200, { fine: 'probably' }],
      };
      const [status, body] = answer[mode];
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => fileService.listen(0, '127.0.0.1', resolve));
  const { port } = fileService.address() as { port: number };
  config.FILE_SERVICE_URL = `http://127.0.0.1:${String(port)}`;
});

afterAll(async () => {
  await new Promise((resolve) => fileService.close(resolve));
});

const target = {
  sessionId: 'sess1',
  state: LiveSessionState.ACTIVE,
  capability: LiveCapability.BROWSER_CAPTURE,
  runId: 'run1',
  captureSessionId: 'sess1',
  lastHeartbeatAt: new Date(),
  startedAt: new Date(),
};
const repository = { findTarget: vi.fn() };
const access = { requireRunning: vi.fn() };
const manager = {
  claimRateSlot: vi.fn(),
  enqueue: vi.fn((_runId: string, chunk: unknown) => {
    events.push('queue');
    queue.push(chunk);
    return Promise.resolve();
  }),
};

beforeEach(async () => {
  mode = 'clean';
  scans.length = 0;
  events.length = 0;
  queue.length = 0;
  repository.findTarget.mockReset().mockResolvedValue(target);
  access.requireRunning.mockReset().mockResolvedValue(undefined);
  manager.claimRateSlot.mockReset().mockResolvedValue(true);
  manager.enqueue.mockClear();
  const testing = await Test.createTestingModule({
    controllers: [LiveCaptureController],
    providers: [
      LiveCaptureService,
      LiveMediaGuardService,
      FileScanClient,
      { provide: LiveCaptureRepository, useValue: repository },
      { provide: LiveCaptureManager, useValue: manager },
      { provide: LiveAccessService, useValue: access },
      { provide: APP_GUARD, useClass: HeaderUserGuard },
    ],
  }).compile();
  app = testing.createNestApplication({ logger: false });
  // The raw parser exactly as bootstrapLiveApi mounts it.
  app.use(
    '/api/v1/live/sessions/:sessionId/audio',
    raw({ type: LIVE_CAPTURE_CONTENT_TYPE, limit: LIVE_CAPTURE_BODY_LIMIT }),
  );
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterEach(async () => {
  await app.close();
});

const wav = pcmToWav(Buffer.alloc(6 * 32_000), 16_000, 1);

async function post(
  body: Buffer = wav,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${base}/api/v1/live/sessions/sess1/audio`, {
    method: 'POST',
    headers: {
      'content-type': LIVE_CAPTURE_CONTENT_TYPE,
      'x-chunk-start-at': String(Date.now() - 6000),
      ...headers,
    },
    body: new Uint8Array(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('a clean chunk', () => {
  it('is scanned once, as the same bytes under a fixed name, and only then queued: 202', async () => {
    const answer = await post();
    expect(answer).toEqual({ status: 202, body: { accepted: true } });
    expect(events).toEqual(['scan', 'queue']);
    expect(scans).toHaveLength(1);
    expect(scans[0]?.authorization).toBe(`Service ${'x'.repeat(32)}`);
    expect(scans[0]?.body).toEqual({
      filename: 'capture.wav',
      mimeType: 'audio/wav',
      contentBase64: wav.toString('base64'),
    });
    expect(queue).toHaveLength(1);
  });
});

describe('an infected or refused chunk is never queued', () => {
  it('422 with the audio-invalid code, and no signature or reason in the answer', async () => {
    mode = 'infected';
    const answer = await post();
    expect(answer.status).toBe(422);
    expect(answer.body).toMatchObject({ errorCode: 'LIVE_CAPTURE_AUDIO_INVALID' });
    expect(JSON.stringify(answer.body)).not.toMatch(/eicar|antivirus|signature/iu);
    expect(queue).toHaveLength(0);
    expect(manager.enqueue).not.toHaveBeenCalled();
  });
});

describe('a scanner with no verdict never lets a chunk through (fail closed)', () => {
  it.each([
    ['is down (503)', 'down'],
    ['hangs up', 'broken'],
    ['answers something that is not a verdict', 'not-a-verdict'],
  ] as const)(
    '503 with its own host-free code when file-service %s, nothing queued',
    async (_name, which) => {
      mode = which;
      const answer = await post();
      expect(answer.status).toBe(503);
      expect(answer.body).toMatchObject({ errorCode: 'LIVE_CAPTURE_SCAN_UNAVAILABLE' });
      expect(JSON.stringify(answer.body)).not.toMatch(/127\.0\.0\.1|file-service|ECONN|clam/iu);
      expect(queue).toHaveLength(0);
    },
  );

  it('the next chunk goes through once the scanner is back', async () => {
    mode = 'down';
    expect((await post()).status).toBe(503);
    mode = 'clean';
    expect((await post()).status).toBe(202);
    expect(queue).toHaveLength(1);
  });

  it('no file-service at all (nothing listens) is a 503, not a pass', async () => {
    const original = config.FILE_SERVICE_URL;
    config.FILE_SERVICE_URL = 'http://127.0.0.1:1';
    try {
      expect((await post()).status).toBe(503);
      expect(queue).toHaveLength(0);
    } finally {
      config.FILE_SERVICE_URL = original;
    }
  });
});

describe('what never reaches the scanner', () => {
  it.each([
    ['a body that is not a WAV', Buffer.from('<html>definitely not audio</html>')],
    ['a stereo WAV', pcmToWav(Buffer.alloc(2 * 64_000), 16_000, 2)],
    ['a body over 400 KB', Buffer.alloc(400 * 1024 + 1)],
  ])('%s is refused first, so file-service is never called', async (_name, body) => {
    const answer = await post(body);
    expect([413, 422]).toContain(answer.status);
    expect(scans).toHaveLength(0);
    expect(queue).toHaveLength(0);
  });

  it('a chunk with a wrong time is refused before the scan', async () => {
    expect((await post(wav, { 'x-chunk-start-at': 'soon' })).status).toBe(422);
    expect(scans).toHaveLength(0);
  });

  it('a caller who is not the owner, a session that is not analysing and a chunk sent too fast are all refused before the scan', async () => {
    repository.findTarget.mockResolvedValueOnce(null);
    expect((await post()).status).toBe(404);
    repository.findTarget.mockResolvedValueOnce({ ...target, state: LiveSessionState.PAUSED });
    expect((await post()).status).toBe(409);
    manager.claimRateSlot.mockResolvedValueOnce(false);
    expect((await post()).status).toBe(429);
    expect(scans).toHaveLength(0);
    expect(queue).toHaveLength(0);
  });
});
