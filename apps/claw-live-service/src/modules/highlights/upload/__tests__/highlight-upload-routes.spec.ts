// `/highlights/uploads` over HTTP (ADR-254, ADR-259): the real controller, gate, error filter, route service,
// token service and file adapter on a temp volume, and the isolated worker's real check loop, check service
// and clamd client against a fake clamd on a real socket. Only the database, ffprobe, the policy and the
// entitlements are fakes. The security cases of rule 69 are tested here through the real routes.

import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { type CanActivate, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import {
  HighlightErrorCode,
  HighlightUploadStatus,
  type HighlightUploadView,
  Permission,
} from '@claw/shared-types';
import { raw } from 'express';

import { HighlightUploadStatus as DbStatus } from '../../../../generated/prisma';
import {
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_POLICY_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import {
  highlightProbeTokenKey,
  readHighlightProbeTokenClaims,
} from '../../media/utilities/highlight-probe-token.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightUploadCheckCopyAdapter } from '../../upload-check/adapters/highlight-upload-check-copy.adapter';
import { HighlightUploadCheckFilesAdapter } from '../../upload-check/adapters/highlight-upload-check-files.adapter';
import { HighlightClamdClient } from '../../upload-check/clients/highlight-clamd.client';
import { HighlightUploadCheckLoopService } from '../../upload-check/services/highlight-upload-check-loop.service';
import { HighlightUploadCheckService } from '../../upload-check/services/highlight-upload-check.service';
import {
  type FakeClamd,
  fakeVirusMarker,
  startFakeClamd,
} from '../../upload-check/__tests__/support/fake-clamd';
import { FakeUploadCheckRepository } from '../../upload-check/__tests__/support/fake-upload-check-repository';
import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import {
  HIGHLIGHT_UPLOAD_CHUNK_BODY_LIMIT,
  HIGHLIGHT_UPLOAD_CHUNK_BYTES,
  HIGHLIGHT_UPLOAD_CHUNK_CONTENT_TYPE,
  HIGHLIGHT_UPLOAD_CHUNK_ROUTE,
} from '../constants/highlight-upload.constants';
import { HighlightUploadController } from '../controllers/highlight-upload.controller';
import { HighlightUploadRepository } from '../repositories/highlight-upload.repository';
import { HighlightUploadKeepService } from '../services/highlight-upload-keep.service';
import { HighlightUploadRouteService } from '../services/highlight-upload-route.service';
import { HighlightUploadTokenService } from '../services/highlight-upload-token.service';
import { createUploadRoot, FakeUploadRepository } from './support/highlight-upload-world';

const SECRET = 'j'.repeat(40);
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    jwtSecret: () => SECRET,
    get: () => ({ LIVE_ROLE: 'all', NODE_ENV: 'test', HIGHLIGHT_UPLOAD_SCAN_DEV_SKIP: false }),
  },
}));

class HeaderUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string>;
      user?: { id: string };
    }>();
    request.user = { id: request.headers['x-test-user'] ?? 'alice' };
    return true;
  }
}

const GIB = 1024 ** 3;
const MIB = 1024 * 1024;
const MP4 = 'mov,mp4,m4a,3gp,3g2,mj2';
const config = {
  featureEnabled: true,
  killSwitch: false,
  maxSourceBytes: 8 * GIB,
  maxSourceHeight: 1080,
  diskBudgetBytes: 100 * GIB,
  minFreeDiskBytes: 0,
  maxUploadBytes: (64 * MIB) as number | undefined,
  fileSourceEnabled: undefined as boolean | undefined,
  maxOpenUploadBytesPerUser: undefined as number | undefined,
  freeMaxOpenUploadBytesPerUser: undefined as number | undefined,
  freeUploadSharePercent: undefined as number | undefined,
};
/** Users on a priced plan; everyone else is on Free. */
const paidUsers = new Set<string>();
const policy = {
  active: vi.fn(() => Promise.resolve({ version: 1, config })),
  planPolicy: vi.fn(() => ({ enabled: true, maxSourceSeconds: 1800, jobsPerDay: 1 })),
};
const entitlements = {
  getEntitlements: vi.fn((userId: string) =>
    Promise.resolve({
      isAdmin: false,
      permissions: [Permission.HIGHLIGHTS_USE],
      plan: { slug: paidUsers.has(userId) ? 'starter' : 'free' },
      featureAccess: { HIGHLIGHTS: 'ENABLED' },
    }),
  ),
};
const info = {
  durationMs: 600_000,
  width: 1920,
  height: 1080,
  framesPerSecond: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  hasVideo: true,
  hasAudio: true,
  formatName: MP4 as string | null,
};
let probed: Record<string, unknown> | HighlightError = info;
const tool = {
  probeFile: vi.fn(async (path: string) => {
    if (probed instanceof HighlightError) throw probed;
    return { ...info, ...probed, bytes: BigInt((await stat(path)).size) };
  }),
};

let world: Awaited<ReturnType<typeof createUploadRoot>>;
let repository: FakeUploadRepository;
let clamd: FakeClamd;
let checkRepository: FakeUploadCheckRepository;
let loop: HighlightUploadCheckLoopService;
let app: INestApplication;
let base = '';

beforeEach(async () => {
  world = await createUploadRoot();
  repository = new FakeUploadRepository();
  clamd = await startFakeClamd();
  checkRepository = new FakeUploadCheckRepository(repository.rows);
  loop = new HighlightUploadCheckLoopService(
    checkRepository as never,
    new HighlightUploadCheckService(
      world.root,
      new HighlightUploadCheckFilesAdapter(),
      new HighlightClamdClient({ host: '127.0.0.1', port: clamd.port }),
      tool as never,
      new HighlightUploadCheckCopyAdapter(),
    ),
    new HighlightUploadCheckCopyAdapter(),
    world.root,
  );
  probed = info;
  tool.probeFile.mockClear();
  config.maxUploadBytes = 64 * MIB;
  config.fileSourceEnabled = undefined;
  config.maxOpenUploadBytesPerUser = undefined;
  config.freeMaxOpenUploadBytesPerUser = undefined;
  config.freeUploadSharePercent = undefined;
  paidUsers.clear();
  config.diskBudgetBytes = 100 * GIB;
  config.killSwitch = false;
  config.minFreeDiskBytes = 0;
  const testing = await Test.createTestingModule({
    controllers: [HighlightUploadController],
    providers: [
      HighlightUploadKeepService,
      HighlightUploadRouteService,
      HighlightUploadTokenService,
      HighlightUploadFilesAdapter,
      HighlightKeyedQueueService,
      HighlightAccessService,
      { provide: HighlightUploadRepository, useValue: repository },
      { provide: HIGHLIGHT_MEDIA_ROOT, useValue: world.root },
      { provide: HIGHLIGHT_MEDIA_TOOL_PORT, useValue: tool },
      { provide: HIGHLIGHT_POLICY_PORT, useValue: policy },
      { provide: ENTITLEMENTS_ADAPTER, useValue: entitlements },
      { provide: APP_GUARD, useClass: HeaderUserGuard },
    ],
  }).compile();
  app = testing.createNestApplication({ logger: false });
  app.use(
    HIGHLIGHT_UPLOAD_CHUNK_ROUTE,
    raw({ type: HIGHLIGHT_UPLOAD_CHUNK_CONTENT_TYPE, limit: HIGHLIGHT_UPLOAD_CHUNK_BODY_LIMIT }),
  );
  app.setGlobalPrefix('api/v1');
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1/highlights/uploads`;
});

afterEach(async () => {
  await app.close();
  await clamd.close();
  await world.remove();
});

/** The isolated worker: claims queued checks one at a time until none is due. */
async function worker(): Promise<void> {
  while (await loop.tick()) {
    // each pass is one check
  }
}

type Answer<TBody = Record<string, unknown>> = { status: number; body: TBody };

async function call<TBody = Record<string, unknown>>(
  method: string,
  path: string,
  options: { user?: string; json?: unknown; body?: Buffer; type?: string } = {},
): Promise<Answer<TBody>> {
  const headers: Record<string, string> = { 'x-test-user': options.user ?? 'alice' };
  if (options.json !== undefined) headers['content-type'] = 'application/json';
  if (options.body !== undefined)
    headers['content-type'] = options.type ?? HIGHLIGHT_UPLOAD_CHUNK_CONTENT_TYPE;
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: options.json === undefined ? options.body : JSON.stringify(options.json),
  });
  const text = await response.text();
  return { status: response.status, body: (text === '' ? {} : JSON.parse(text)) as TBody };
}

/** A file of `size` bytes with a recognizable content and a real MP4 signature (`ftyp` at byte 4). */
function content(size: number): Buffer {
  const data = Buffer.alloc(size, 'v');
  if (size >= 12)
    Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]).copy(data);
  return data;
}

async function create(
  size: number,
  user = 'alice',
  extension = 'mp4',
): Promise<Answer<HighlightUploadView & { message?: string }>> {
  return call<HighlightUploadView & { message?: string }>('POST', '', {
    user,
    json: { sizeBytes: size, extension },
  });
}

async function sendAll(id: string, data: Buffer, user = 'alice'): Promise<void> {
  for (let index = 0; index * HIGHLIGHT_UPLOAD_CHUNK_BYTES < data.length; index += 1) {
    const start = index * HIGHLIGHT_UPLOAD_CHUNK_BYTES;
    const sent = await call('POST', `/${id}/chunks/${String(index)}`, {
      user,
      body: data.subarray(start, start + HIGHLIGHT_UPLOAD_CHUNK_BYTES),
    });
    expect(sent.status).toBe(200);
  }
}

/** Create, send, complete and wait for the check. */
async function upload(size = MIB, user = 'alice'): Promise<HighlightUploadView> {
  const made = await create(size, user);
  expect(made.status).toBe(201);
  await sendAll(made.body.id, content(size), user);
  expect((await call('POST', `/${made.body.id}/complete`, { user })).status).toBe(202);
  await worker();
  return (await call<HighlightUploadView>('GET', `/${made.body.id}`, { user })).body;
}

const folders = (): Promise<string[]> =>
  readdir(join(world.root, 'uploads')).catch(() => [] as string[]);

describe('a good upload', () => {
  it('goes create, chunks, complete, check, and ends with a signed source for the estimate', async () => {
    const size = HIGHLIGHT_UPLOAD_CHUNK_BYTES + 10;
    const made = await create(size);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({
      status: 'UPLOADING',
      sizeBytes: size,
      chunkBytes: HIGHLIGHT_UPLOAD_CHUNK_BYTES,
      totalChunks: 2,
      receivedChunks: [],
      maxSourceSeconds: 1800,
      maxUploadBytes: 64 * MIB,
    });
    const first = await call<HighlightUploadView>('POST', `/${made.body.id}/chunks/1`, {
      body: content(10),
    });
    expect(first.body.receivedChunks).toEqual([1]);
    expect((await call('POST', `/${made.body.id}/complete`)).status).toBe(409);
    await call('POST', `/${made.body.id}/chunks/0`, {
      body: content(HIGHLIGHT_UPLOAD_CHUNK_BYTES),
    });
    const done = await call<HighlightUploadView>('POST', `/${made.body.id}/complete`);
    expect(done.status).toBe(202);
    expect(done.body.status).toBe(HighlightUploadStatus.VALIDATING);
    // The API only queued the check: no tool ran on the bytes here, and the file is sealed as source.bin.
    expect(tool.probeFile).not.toHaveBeenCalled();
    expect(await readdir(join(world.root, 'uploads', made.body.id))).toEqual(['source.bin']);
    await worker();
    expect(tool.probeFile).toHaveBeenCalledTimes(1);
    const ready = (await call<HighlightUploadView>('GET', `/${made.body.id}`)).body;
    expect(ready.status).toBe(HighlightUploadStatus.READY);
    const source = ready.source;
    expect(source).toMatchObject({
      platform: 'UPLOAD',
      watchUrl: '',
      title: null,
      durationMs: 600_000,
      width: 1920,
      height: 1080,
    });
    const claims = readHighlightProbeTokenClaims(
      source?.probeToken ?? '',
      'alice',
      highlightProbeTokenKey(SECRET),
      new Date(),
    );
    const expected = createHash('sha256').update(content(size)).digest('hex');
    expect(claims).toMatchObject({
      userId: 'alice',
      sourceIdentity: expected,
      title: null,
      durationMs: 600_000,
      upload: { uploadId: made.body.id, sizeBytes: size },
    });
    // The file is on the volume under random names only, never the user's.
    expect(await readdir(join(world.root, 'uploads', made.body.id))).toEqual(['source.bin']);
    expect((await readFile(join(world.root, 'uploads', made.body.id, 'source.bin'))).length).toBe(
      size,
    );
  });

  it('answers a repeated complete and a repeated status with the same upload', async () => {
    const ready = await upload();
    const again = await call<HighlightUploadView>('POST', `/${ready.id}/complete`);
    expect(again.body.status).toBe(HighlightUploadStatus.READY);
    expect(again.body.source?.probeToken).toBeTruthy();
  });

  it('never sends the file back: there is no route that serves it, and a status carries no bytes', async () => {
    const ready = await upload();
    expect((await call('GET', `/${ready.id}/source`)).status).toBe(404);
    expect((await call('GET', `/${ready.id}/download`)).status).toBe(404);
    expect(JSON.stringify(ready)).not.toContain('vvvv');
  });
});

describe('another user, or a made-up id', () => {
  it('gets a 404 on every route, the same as for an id that does not exist', async () => {
    const made = await create(MIB);
    for (const [method, path, options] of [
      ['POST', `/${made.body.id}/chunks/0`, { user: 'bob', body: content(MIB) }],
      ['POST', `/${made.body.id}/complete`, { user: 'bob' }],
      ['GET', `/${made.body.id}`, { user: 'bob' }],
      ['DELETE', `/${made.body.id}`, { user: 'bob' }],
    ] as const) {
      const foreign = await call(method, path, options);
      const unknown = await call(method, path.replace(made.body.id, 'nosuchupload'), options);
      expect([method, foreign.status, foreign.body]).toEqual([method, 404, unknown.body]);
    }
    // Bob's attempts changed nothing for Alice.
    const mine = await call<HighlightUploadView>('GET', `/${made.body.id}`);
    expect(mine.body.status).toBe(HighlightUploadStatus.UPLOADING);
    expect((await folders()).length).toBe(1);
  });

  it('refuses a path in the id: traversal is a 404, never a file', async () => {
    for (const id of ['..', '..%2F..%2Fetc', '%2e%2e%2fsecret', 'a%00b', 'x'.repeat(200)]) {
      expect([id, (await call('GET', `/${id}`)).status]).toEqual([id, 404]);
      expect([id, (await call('DELETE', `/${id}`)).status]).toEqual([id, 404]);
      expect([id, (await call('POST', `/${id}/chunks/0`, { body: content(4) })).status]).toEqual([
        id,
        404,
      ]);
    }
    expect(await folders()).toEqual([]);
  });

  it("cannot use another user's source token", async () => {
    const ready = await upload();
    const token = ready.source?.probeToken ?? '';
    const key = highlightProbeTokenKey(SECRET);
    expect(readHighlightProbeTokenClaims(token, 'bob', key, new Date())).toBeNull();
    expect(readHighlightProbeTokenClaims(token, 'alice', key, new Date())).not.toBeNull();
    expect(
      readHighlightProbeTokenClaims(token, 'alice', key, new Date(Date.now() + 11 * 60_000)),
    ).toBeNull();
  });
});

describe('create refuses what it must', () => {
  it('a file past the size cap, and a size that is not a plain positive integer', async () => {
    const big = await create(65 * MIB);
    expect([big.status, big.body.message]).toEqual([
      422,
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    ]);
    config.maxUploadBytes = undefined;
    config.maxSourceBytes = 10 * MIB;
    const policyCap = await create(11 * MIB);
    expect(policyCap.status).toBe(422);
    config.maxSourceBytes = 8 * GIB;
    for (const sizeBytes of [0, -5, 1.5, '5', null, Number.MAX_SAFE_INTEGER + 2]) {
      const bad = await call('POST', '', { json: { sizeBytes, extension: 'mp4' } });
      expect([sizeBytes, bad.status]).toEqual([sizeBytes, 400]);
    }
    expect(await folders()).toEqual([]);
  });

  it('an extension that is not a video one, a path, or an extra field', async () => {
    for (const extension of ['exe', 'zip', 'txt', 'm3u8', '../../x', 'mp4/../..', 'a b', 'mp4\0']) {
      const bad = await create(MIB, 'alice', extension);
      expect([extension, bad.status]).toEqual([extension, bad.status === 400 ? 400 : 422]);
      expect(bad.status).not.toBe(201);
    }
    const extra = await call('POST', '', {
      json: { sizeBytes: 10, extension: 'mp4', filename: 'a.mp4' },
    });
    expect(extra.status).toBe(400);
    expect(await folders()).toEqual([]);
  });

  it('a second upload while the first is busy, and an idle one is replaced', async () => {
    const first = await create(MIB);
    await call('POST', `/${first.body.id}/chunks/0`, { body: content(MIB) });
    const second = await create(MIB);
    expect([second.status, second.body.message]).toEqual([
      429,
      HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT,
    ]);
    // Another user is not affected.
    expect((await create(MIB, 'bob')).status).toBe(201);
    // The first goes idle (a closed tab): a new one takes its place and its folder goes.
    const row = repository.rows.get(first.body.id);
    if (row) row.updatedAt = new Date(Date.now() - 5 * 60_000);
    const third = await create(MIB);
    expect(third.status).toBe(201);
    expect(repository.rows.get(first.body.id)?.status).toBe(DbStatus.CANCELLED);
    expect(await folders()).not.toContain(first.body.id);
  });

  it('answers a repeated create for the same untouched file with the same upload', async () => {
    const first = await create(MIB);
    const again = await create(MIB);
    expect([again.status, again.body.id]).toEqual([201, first.body.id]);
    expect(repository.rows.size).toBe(1);
    // Once a chunk arrived it is a busy upload, and another file waits.
    await call('POST', `/${first.body.id}/chunks/0`, { body: content(MIB) });
    expect((await create(MIB)).status).toBe(429);
    expect((await create(2 * MIB)).status).toBe(429);
  });

  it('replaces a checked file nobody used, but never one a job already reads', async () => {
    const ready = await upload();
    repository.jobs.set(ready.id, {
      id: 'job1',
      isEnded: false,
      isDeleting: false,
      isRetryable: false,
      finishedAt: null,
    });
    expect((await create(MIB)).status).toBe(201);
    expect(repository.rows.get(ready.id)?.status).toBe(DbStatus.READY);
    expect(await folders()).toContain(ready.id);
  });

  it('too many in one UTC day', async () => {
    for (let count = 0; count < 5; count += 1) {
      const made = await create(MIB);
      expect(made.status).toBe(201);
      expect((await call('DELETE', `/${made.body.id}`)).status).toBe(204);
    }
    const sixth = await create(MIB);
    expect([sixth.status, sixth.body.message]).toEqual([
      429,
      HighlightErrorCode.HIGHLIGHT_DAILY_UPLOAD_LIMIT,
    ]);
  });

  it('is closed by the file-source switch, the feature switch and the kill switch', async () => {
    config.fileSourceEnabled = false;
    const off = await create(MIB);
    expect([off.status, off.body.message]).toEqual([
      403,
      HighlightErrorCode.HIGHLIGHT_FILE_SOURCE_DISABLED,
    ]);
    config.fileSourceEnabled = true;
    const made = await create(MIB);
    expect(made.status).toBe(201);
    config.fileSourceEnabled = false;
    const chunk = await call('POST', `/${made.body.id}/chunks/0`, { body: content(MIB) });
    expect([chunk.status, chunk.body.message]).toEqual([
      403,
      HighlightErrorCode.HIGHLIGHT_FILE_SOURCE_DISABLED,
    ]);
    config.fileSourceEnabled = undefined;
    config.killSwitch = true;
    expect((await create(MIB, 'bob')).status).toBe(403);
    expect((await call('POST', `/${made.body.id}/chunks/0`, { body: content(MIB) })).status).toBe(
      403,
    );
  });

  it('a disk with too little room', async () => {
    config.diskBudgetBytes = MIB;
    const full = await create(2 * MIB);
    expect([full.status, full.body.message]).toEqual([
      503,
      HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE,
    ]);
    config.diskBudgetBytes = 100 * GIB;
  });
});

describe('chunks', () => {
  it('refuse a wrong length, a wrong index, no body and a wrong content type, and store nothing', async () => {
    const size = HIGHLIGHT_UPLOAD_CHUNK_BYTES + 10;
    const made = (await create(size)).body;
    const cases: Array<[string, Buffer | undefined, string | undefined]> = [
      ['0', content(HIGHLIGHT_UPLOAD_CHUNK_BYTES - 1), undefined],
      ['1', content(11), undefined],
      ['1', content(9), undefined],
      ['2', content(10), undefined],
      ['-1', content(10), undefined],
      ['abc', content(10), undefined],
      ['1', Buffer.alloc(0), undefined],
      ['1', content(10), 'text/plain'],
      ['1', content(10), 'application/json'],
    ];
    for (const [index, body, type] of cases) {
      const sent = await call('POST', `/${made.id}/chunks/${index}`, { body, type });
      expect([index, body?.length, type, sent.status]).toEqual([index, body?.length, type, 400]);
      // A JSON content type is Nest's own parser refusing the body: still a 400 and still nothing stored.
      if (type !== 'application/json') {
        expect(sent.body.message).toBe(HighlightErrorCode.HIGHLIGHT_UPLOAD_CHUNK_INVALID);
      }
    }
    expect((await call<HighlightUploadView>('GET', `/${made.id}`)).body.receivedChunks).toEqual([]);
  });

  it('refuse a body above the limit before the service sees it', async () => {
    const made = (await create(HIGHLIGHT_UPLOAD_CHUNK_BYTES + 10)).body;
    const sent = await call('POST', `/${made.id}/chunks/0`, {
      body: content(HIGHLIGHT_UPLOAD_CHUNK_BYTES + 1024),
    });
    expect(sent.status).toBe(413);
  });

  it('are idempotent: a replay changes nothing, not even with other bytes', async () => {
    const made = (await create(MIB)).body;
    const body = content(MIB);
    const first = await call<HighlightUploadView>('POST', `/${made.id}/chunks/0`, { body });
    const replay = await call<HighlightUploadView>('POST', `/${made.id}/chunks/0`, {
      body: Buffer.alloc(MIB, 'X'),
    });
    expect([first.status, replay.status]).toEqual([200, 200]);
    expect(replay.body.receivedChunks).toEqual([0]);
    expect((await call('POST', `/${made.id}/complete`)).status).toBe(202);
    await worker();
    const stored = await readFile(join(world.root, 'uploads', made.id, 'source.bin'));
    expect(stored.equals(body)).toBe(true);
  });

  it('are refused after complete, after cancel and for a file already checked', async () => {
    const ready = await upload();
    const late = await call('POST', `/${ready.id}/chunks/0`, { body: content(MIB) });
    expect([late.status, late.body.message]).toEqual([
      409,
      HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
    ]);
    const made = (await create(MIB, 'bob')).body;
    expect((await call('DELETE', `/${made.id}`, { user: 'bob' })).status).toBe(204);
    expect(
      (await call('POST', `/${made.id}/chunks/0`, { user: 'bob', body: content(MIB) })).status,
    ).toBe(409);
  });

  it('arrive in any order, in parallel, and are all counted', async () => {
    const size = HIGHLIGHT_UPLOAD_CHUNK_BYTES * 3;
    const made = (await create(size)).body;
    await Promise.all(
      [2, 0, 1].map((index) =>
        call('POST', `/${made.id}/chunks/${String(index)}`, {
          body: content(HIGHLIGHT_UPLOAD_CHUNK_BYTES),
        }),
      ),
    );
    const status = (await call<HighlightUploadView>('GET', `/${made.id}`)).body;
    expect(status.receivedChunks).toEqual([0, 1, 2]);
  });
});

describe('the check on complete', () => {
  const FILE = MIB;

  async function checked(): Promise<HighlightUploadView> {
    const ready = await upload(FILE);
    return ready;
  }

  it.each([
    [
      'a text file renamed to mp4 (ffprobe cannot read it)',
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE),
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
    ],
    [
      'a transport stream',
      { formatName: 'mpegts' },
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    ],
    ['a flash video', { formatName: 'flv' }, HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
    [
      'a WAV',
      { formatName: 'wav', hasVideo: false },
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    ],
    ['no container name', { formatName: null }, HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED],
    [
      'audio only in a real container',
      { hasVideo: false, width: null, height: null },
      HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO,
    ],
    [
      'a video longer than the plan',
      { durationMs: 1801 * 1000 + 20_000 },
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    ],
    [
      'a header that claims six hours in a 1 MiB file',
      { durationMs: 6 * 3600 * 1000 },
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
    ],
    ['4K video', { width: 3840, height: 2160 }, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE],
    [
      'an absurd frame rate (a decoder bomb)',
      { framesPerSecond: 1000 },
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    ],
    [
      'an absurd frame size',
      { width: 9000, height: 1080 },
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    ],
  ])('refuses %s, and deletes the file', async (_name, answer, code) => {
    probed = answer as never;
    const refused = await checked();
    expect(refused.status).toBe(HighlightUploadStatus.REJECTED);
    expect(refused.errorCode).toBe(code);
    expect(refused.source).toBeNull();
    expect(await folders()).toEqual([]);
  });

  it('accepts a video without sound, a WebM and a Matroska file', async () => {
    for (const answer of [
      { hasAudio: false, audioCodec: null },
      { formatName: 'matroska,webm' },
      { formatName: 'webm' },
    ]) {
      probed = answer;
      const ready = await upload(FILE, `user-${JSON.stringify(answer).length}`);
      expect(ready.status).toBe(HighlightUploadStatus.READY);
    }
  });

  it('refuses an unexpected failure of the tool with a plain code, never its text', async () => {
    tool.probeFile.mockRejectedValueOnce(new Error('ffprobe: /secret/path exploded'));
    const refused = await checked();
    expect(refused.errorCode).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
    expect(JSON.stringify(refused)).not.toContain('secret');
  });

  it('keeps a queued check VALIDATING with its limits stored, until the worker claims it', async () => {
    const made = (await create(MIB)).body;
    await sendAll(made.id, content(MIB));
    expect((await call('POST', `/${made.id}/complete`)).status).toBe(202);
    const seen = await call<HighlightUploadView>('GET', `/${made.id}`);
    expect(seen.body.status).toBe(HighlightUploadStatus.VALIDATING);
    expect(seen.body.source).toBeNull();
    expect(repository.rows.get(made.id)).toMatchObject({
      status: DbStatus.VALIDATING,
      checkMaxSeconds: 1800,
      checkMaxHeight: 1080,
      checkMaxBytes: BigInt(64 * MIB),
      scannedAt: null,
    });
    // Chunks are closed once the check is queued, and a second complete only repeats the view.
    expect((await call('POST', `/${made.id}/chunks/0`, { body: content(MIB) })).status).toBe(409);
    const again = await call<HighlightUploadView>('POST', `/${made.id}/complete`);
    expect(again.body.status).toBe(HighlightUploadStatus.VALIDATING);
    expect(checkRepository.writes).toEqual([]);
    await worker();
    expect((await call<HighlightUploadView>('GET', `/${made.id}`)).body.status).toBe(
      HighlightUploadStatus.READY,
    );
    expect(repository.rows.get(made.id)?.scannedAt).toBeInstanceOf(Date);
  });

  it('refuses a file that is not an MP4, MOV, WebM or Matroska by its first bytes, before any scan or probe', async () => {
    const made = (await create(MIB)).body;
    await sendAll(made.id, Buffer.alloc(MIB, 'v'));
    await call('POST', `/${made.id}/complete`);
    await worker();
    const seen = (await call<HighlightUploadView>('GET', `/${made.id}`)).body;
    expect(seen.status).toBe(HighlightUploadStatus.REJECTED);
    expect(seen.errorCode).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    expect(clamd.connections).toBe(0);
    expect(tool.probeFile).not.toHaveBeenCalled();
    expect(await folders()).toEqual([]);
  });
});

describe('the safety scan', () => {
  it('refuses an infected file with a plain code, never names the signature, and deletes the file', async () => {
    const size = MIB;
    const data = content(size);
    fakeVirusMarker().copy(data, 4096);
    const made = (await create(size)).body;
    await sendAll(made.id, data);
    await call('POST', `/${made.id}/complete`);
    await worker();
    const poll = await call<HighlightUploadView>('GET', `/${made.id}`);
    expect(poll.body.status).toBe(HighlightUploadStatus.REJECTED);
    expect(poll.body.errorCode).toBe(HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED);
    expect(poll.body.source).toBeNull();
    expect(JSON.stringify(poll.body).toLowerCase()).not.toContain('marker');
    expect(tool.probeFile).not.toHaveBeenCalled();
    expect(await folders()).toEqual([]);
    expect(repository.rows.get(made.id)?.scannedAt).toBeNull();
  });

  it('never hands a token for a READY row the scan did not clear', async () => {
    const ready = await upload();
    expect(ready.source?.probeToken).toBeTruthy();
    const row = repository.rows.get(ready.id);
    if (row) row.scannedAt = null;
    const again = (await call<HighlightUploadView>('GET', `/${ready.id}`)).body;
    expect(again.source).toBeNull();
  });

  it('says the check is still running while a scanner is down, and never accepts the file unscanned', async () => {
    await clamd.close();
    const made = (await create(MIB)).body;
    await sendAll(made.id, content(MIB));
    await call('POST', `/${made.id}/complete`);
    await worker();
    const seen = (await call<HighlightUploadView>('GET', `/${made.id}`)).body;
    expect(seen.status).toBe(HighlightUploadStatus.VALIDATING);
    expect(seen.source).toBeNull();
    expect(tool.probeFile).not.toHaveBeenCalled();
    expect(repository.rows.get(made.id)?.checkRetryAt).toBeInstanceOf(Date);
  });

  it('a user cannot finish the check themselves: no route moves a row to READY', async () => {
    const made = (await create(MIB)).body;
    for (const [method, path] of [
      ['PUT', `/${made.id}`],
      ['PATCH', `/${made.id}`],
      ['POST', `/${made.id}/ready`],
      ['POST', `/${made.id}/check`],
      ['POST', `/${made.id}/scan`],
    ] as const) {
      expect([
        method,
        path,
        (await call(method, path, { json: { status: 'READY' } })).status,
      ]).toEqual([method, path, 404]);
    }
    expect(repository.rows.get(made.id)?.status).toBe(DbStatus.UPLOADING);
  });

  it("another user's complete cannot queue or read someone else's check", async () => {
    const made = (await create(MIB)).body;
    await sendAll(made.id, content(MIB));
    expect((await call('POST', `/${made.id}/complete`, { user: 'bob' })).status).toBe(404);
    expect(repository.rows.get(made.id)?.status).toBe(DbStatus.UPLOADING);
    expect((await call('POST', `/${made.id}/complete`)).status).toBe(202);
    expect((await call('GET', `/${made.id}`, { user: 'bob' })).status).toBe(404);
  });
});

describe('cancel', () => {
  it('removes the folder, is repeatable, and is refused for a file a job is waiting for', async () => {
    const made = (await create(MIB)).body;
    expect((await call('DELETE', `/${made.id}`)).status).toBe(204);
    expect((await call('DELETE', `/${made.id}`)).status).toBe(204);
    expect(await folders()).toEqual([]);
    expect((await call<HighlightUploadView>('GET', `/${made.id}`)).body.status).toBe(
      HighlightUploadStatus.CANCELLED,
    );
    const ready = await upload(MIB, 'carol');
    repository.jobs.set(ready.id, {
      id: 'job9',
      isEnded: false,
      isDeleting: false,
      isRetryable: false,
      finishedAt: null,
    });
    expect((await call('DELETE', `/${ready.id}`, { user: 'carol' })).status).toBe(409);
    expect(await folders()).toContain(ready.id);
  });

  it('a READY upload that a job took no longer hands out a token', async () => {
    const ready = await upload();
    repository.jobs.set(ready.id, {
      id: 'job2',
      isEnded: false,
      isDeleting: false,
      isRetryable: false,
      finishedAt: null,
    });
    const seen = (await call<HighlightUploadView>('GET', `/${ready.id}`)).body;
    expect(seen.status).toBe(HighlightUploadStatus.READY);
    expect(seen.source).toBeNull();
  });
});

describe('the open upload bytes of one user', () => {
  /** A checked file a job still waits for: it keeps its bytes until the worker copied it. */
  async function held(size: number, user = 'alice'): Promise<string> {
    const done = await upload(size, user);
    repository.jobs.set(done.id, {
      id: `job-${done.id}`,
      isEnded: false,
      isDeleting: false,
      isRetryable: false,
      finishedAt: null,
    });
    return done.id;
  }

  async function seeded(size: bigint, status: DbStatus): Promise<string> {
    const row = await repository.create({
      userId: 'alice',
      extension: 'mp4',
      sizeBytes: size,
      chunkBytes: HIGHLIGHT_UPLOAD_CHUNK_BYTES,
      totalChunks: 1,
    });
    const stored = repository.rows.get(row.id);
    if (stored) stored.status = status;
    repository.jobs.set(row.id, {
      id: 'j',
      isEnded: false,
      isDeleting: false,
      isRetryable: false,
      finishedAt: null,
    });
    return row.id;
  }

  it('refuses a create that would pass the policy cap, and writes nothing', async () => {
    config.maxOpenUploadBytesPerUser = 3 * MIB;
    await held(2 * MIB);
    const refused = await create(2 * MIB);
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({
      errorCode: HighlightErrorCode.HIGHLIGHT_UPLOAD_SPACE_LIMIT,
    });
    expect(repository.rows.size).toBe(1);
  });

  it('allows a create that lands exactly on the cap, and counts only the caller', async () => {
    config.maxOpenUploadBytesPerUser = 3 * MIB;
    await held(2 * MIB);
    expect((await create(2 * MIB, 'bob')).status).toBe(201);
    expect((await create(MIB)).status).toBe(201);
  });

  it('refuses one file bigger than the cap', async () => {
    config.maxOpenUploadBytesPerUser = MIB;
    expect((await create(2 * MIB)).status).toBe(429);
    expect(repository.rows.size).toBe(0);
  });

  it('frees the room of an upload whose job is done with it', async () => {
    config.maxOpenUploadBytesPerUser = 3 * MIB;
    const id = await held(2 * MIB);
    expect((await create(2 * MIB)).status).toBe(429);
    const stored = repository.rows.get(id);
    if (stored) stored.status = DbStatus.CONSUMED;
    expect((await create(2 * MIB)).status).toBe(201);
  });

  it('caps at 4 GiB when the policy names no number, counting queued checks too', async () => {
    paidUsers.add('alice');
    await seeded(BigInt(4 * GIB - MIB), DbStatus.READY);
    expect((await create(2 * MIB)).status).toBe(429);
    expect((await create(MIB)).status).toBe(201);
  });

  it('answers a repeated create for the same untouched upload even at the cap', async () => {
    config.maxOpenUploadBytesPerUser = MIB;
    const first = await create(MIB);
    const again = await create(MIB);
    expect([again.status, again.body.id]).toEqual([201, first.body.id]);
  });
});

describe('many accounts cannot fill the shared upload space', () => {
  const refusedAs = (code: HighlightErrorCode) => ({ body: { errorCode: code } });

  /** A checked file a waiting job holds, written without a single byte of traffic. */
  async function parked(user: string, size: number): Promise<void> {
    const made = await create(size, user);
    expect(made.status).toBe(201);
    const stored = repository.rows.get(made.body.id);
    if (stored) stored.status = DbStatus.READY;
    repository.jobs.set(made.body.id, {
      id: 'j',
      isEnded: false,
      isDeleting: false,
      isRetryable: false,
      finishedAt: null,
    });
  }

  beforeEach(() => {
    config.maxUploadBytes = 2 * MIB;
  });

  it('lets a Free account hold one largest file, and a priced plan more', async () => {
    paidUsers.add('paid');
    await parked('alice', 2 * MIB);
    await parked('paid', 2 * MIB);
    expect(await create(MIB)).toMatchObject(
      refusedAs(HighlightErrorCode.HIGHLIGHT_UPLOAD_SPACE_LIMIT),
    );
    expect((await create(2 * MIB, 'paid')).status).toBe(201);
  });

  it('lets an administrator raise the Free cap, never past the per-user cap', async () => {
    config.freeMaxOpenUploadBytesPerUser = 4 * MIB;
    config.maxOpenUploadBytesPerUser = 3 * MIB;
    await parked('alice', 2 * MIB);
    expect((await create(2 * MIB)).status).toBe(429);
    expect((await create(MIB)).status).toBe(201);
  });

  it('refuses Free once half the budget is held, and keeps the rest for priced plans', async () => {
    config.diskBudgetBytes = 8 * MIB;
    paidUsers.add('paid');
    await parked('bob', 2 * MIB);
    await parked('carol', 2 * MIB);
    const refused = await create(MIB, 'dave');
    expect(refused.status).toBe(503);
    expect(refused).toMatchObject(refusedAs(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE));
    expect(repository.rows.size).toBe(2);
    expect((await create(2 * MIB, 'paid')).status).toBe(201);
  });

  it('holds the share against many Free creates at once', async () => {
    config.diskBudgetBytes = 8 * MIB;
    const answers = await Promise.all(
      Array.from({ length: 8 }, (_unused, index) => create(2 * MIB, `user-${String(index)}`)),
    );
    expect(answers.filter((answer) => answer.status === 201)).toHaveLength(2);
  });

  it('never shrinks what one Free upload can do: an empty volume takes the largest file', async () => {
    config.diskBudgetBytes = 3 * MIB;
    expect((await create(2 * MIB)).status).toBe(201);
    expect((await create(MIB, 'bob')).status).toBe(503);
  });

  it('follows the share an administrator sets', async () => {
    config.diskBudgetBytes = 8 * MIB;
    config.freeUploadSharePercent = 100;
    for (const user of ['bob', 'carol', 'dave', 'erin']) await parked(user, 2 * MIB);
    expect((await create(MIB, 'frank')).status).toBe(503);
  });

  it('does not count the upload a Free create replaces against the share', async () => {
    config.diskBudgetBytes = 4 * MIB;
    const made = await create(2 * MIB);
    const stored = repository.rows.get(made.body.id);
    if (stored) stored.updatedAt = new Date(Date.now() - 3 * 60_000);
    expect((await create(2 * MIB, 'alice', 'webm')).status).toBe(201);
  });
});

// A partly received upload now waits a day (not an hour): it keeps holding its room, and every limit
// on that room still applies.
describe('the limits around a partly received upload kept for a day', () => {
  async function paused(user: string, size: number): Promise<string> {
    const made = await create(size, user);
    expect(made.status).toBe(201);
    await call('POST', `/${made.body.id}/chunks/0`, {
      user,
      body: content(size).subarray(0, HIGHLIGHT_UPLOAD_CHUNK_BYTES),
    });
    const stored = repository.rows.get(made.body.id);
    if (stored) stored.updatedAt = new Date(Date.now() - 20 * 3_600_000);
    return made.body.id;
  }

  it('still counts it against the disk budget and the Free share', async () => {
    config.maxUploadBytes = 8 * MIB;
    config.diskBudgetBytes = 12 * MIB;
    paidUsers.add('paid');
    await paused('alice', 5 * MIB);
    // The Free share is never below one largest file (8 MiB here): 5 held and 4 more pass it.
    expect(await create(4 * MIB, 'bob')).toMatchObject({
      status: 503,
      body: { errorCode: HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE },
    });
    expect((await create(8 * MIB, 'paid')).status).toBe(503);
  });

  it('still counts it against the per-user cap of open bytes', async () => {
    config.maxUploadBytes = 8 * MIB;
    config.maxOpenUploadBytesPerUser = 8 * MIB;
    const done = await upload(5 * MIB);
    repository.jobs.set(done.id, {
      id: 'job-held',
      isEnded: false,
      isDeleting: false,
      isRetryable: false,
      finishedAt: null,
    });
    await paused('alice', 3 * MIB);
    expect((await create(4 * MIB)).status).toBe(429);
  });

  it('still refuses a create when the volume is below the free-disk floor', async () => {
    config.maxUploadBytes = 8 * MIB;
    await paused('alice', 5 * MIB);
    config.minFreeDiskBytes = Number.MAX_SAFE_INTEGER;
    expect(await create(MIB, 'bob')).toMatchObject({
      status: 503,
      body: { errorCode: HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE },
    });
  });

  it('still refuses a second file while it is receiving, and replaces it only once idle', async () => {
    config.maxUploadBytes = 8 * MIB;
    const id = await paused('alice', 5 * MIB);
    const stored = repository.rows.get(id);
    if (stored) stored.updatedAt = new Date();
    expect(await create(MIB, 'alice', 'webm')).toMatchObject({
      body: { errorCode: HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT },
    });
    if (stored) stored.updatedAt = new Date(Date.now() - 3 * 60_000);
    expect((await create(MIB, 'alice', 'webm')).status).toBe(201);
    expect(repository.rows.get(id)?.status).toBe(DbStatus.CANCELLED);
  });

  it('answers a day for it and the policy value when named', async () => {
    config.maxUploadBytes = 8 * MIB;
    const made = await create(5 * MIB);
    const sent = await call<HighlightUploadView>('POST', `/${made.body.id}/chunks/0`, {
      body: content(5 * MIB).subarray(0, HIGHLIGHT_UPLOAD_CHUNK_BYTES),
    });
    const hours = (value: string): number =>
      Math.round((new Date(value).getTime() - Date.now()) / 3_600_000);
    expect(hours(sent.body.expiresAt)).toBe(24);
    const read = await call<HighlightUploadView>('GET', `/${made.body.id}`);
    expect(hours(read.body.expiresAt)).toBe(24);
  });
});

describe('a refused create leaves the upload it would have replaced', () => {
  /** An unfinished upload old enough to be replaced by a new one. */
  async function idle(size: number): Promise<string> {
    const made = await create(size);
    const stored = repository.rows.get(made.body.id);
    if (stored) stored.updatedAt = new Date(Date.now() - 3 * 60_000);
    return made.body.id;
  }
  const status = (id: string): string | undefined => repository.rows.get(id)?.status;
  const hasFolder = async (id: string): Promise<boolean> =>
    (await readdir(join(world.root, 'uploads'))).includes(id);

  it('on the per-user cap', async () => {
    config.maxOpenUploadBytesPerUser = 3 * MIB;
    const done = await upload(2 * MIB);
    repository.jobs.set(done.id, {
      id: 'job-held',
      isEnded: false,
      isDeleting: false,
      isRetryable: false,
      finishedAt: null,
    });
    const old = await idle(MIB);
    expect((await create(2 * MIB)).status).toBe(429);
    expect(status(old)).toBe(DbStatus.UPLOADING);
    expect(await hasFolder(old)).toBe(true);
  });

  it('on the disk budget', async () => {
    const old = await idle(MIB);
    expect((await create(2 * MIB, 'bob')).status).toBe(201);
    config.diskBudgetBytes = 3 * MIB;
    expect((await create(2 * MIB)).status).toBe(503);
    expect(status(old)).toBe(DbStatus.UPLOADING);
  });

  it('when the new file cannot be prepared', async () => {
    const old = await idle(MIB);
    const prepare = vi
      .spyOn(HighlightUploadFilesAdapter.prototype, 'prepare')
      .mockRejectedValueOnce(new Error('no space'));
    expect((await create(2 * MIB)).status).toBe(503);
    prepare.mockRestore();
    expect(status(old)).toBe(DbStatus.UPLOADING);
    expect(repository.rows.size).toBe(1);
  });

  it('and a create that works still replaces it, not counting its bytes', async () => {
    config.maxOpenUploadBytesPerUser = 2 * MIB;
    config.diskBudgetBytes = 2 * MIB;
    const old = await idle(2 * MIB);
    const made = await create(2 * MIB, 'alice', 'webm');
    expect(made.status).toBe(201);
    expect(status(old)).toBe(DbStatus.CANCELLED);
    expect(await hasFolder(old)).toBe(false);
    expect(status(made.body.id)).toBe(DbStatus.UPLOADING);
  });

  it('refreshes an untouched upload it hands out again, so the sweeper leaves it', async () => {
    const old = await idle(MIB);
    const stored = repository.rows.get(old);
    if (stored) stored.updatedAt = new Date(Date.now() - 9 * 60_000);
    const again = await create(MIB);
    expect(again.body.id).toBe(old);
    expect(Date.now() - (repository.rows.get(old)?.updatedAt.getTime() ?? 0)).toBeLessThan(5000);
  });

  it('starts a new upload when the untouched one ended just before it was refreshed', async () => {
    const old = await idle(MIB);
    const touch = repository.touchUntouched.bind(repository);
    repository.touchUntouched = (userId, id) => {
      const row = repository.rows.get(id);
      if (row) row.status = DbStatus.EXPIRED;
      return touch(userId, id);
    };
    const made = await create(MIB);
    expect(made.status).toBe(201);
    expect(made.body.id).not.toBe(old);
  });
});
