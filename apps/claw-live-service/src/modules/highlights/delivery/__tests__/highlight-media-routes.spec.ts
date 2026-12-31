import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { IS_PUBLIC_KEY } from '@claw/shared-auth';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';
import {
  type CanActivate,
  type ExecutionContext,
  Global,
  type INestApplication,
  Module,
  UnauthorizedException,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';

import { AppConfig } from '../../../../app/config/app.config';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  fakeMatches,
  type FakeRow,
  FakeTable,
} from '../../jobs/__tests__/fixtures/highlight-fake-table.fixture';
import { HIGHLIGHT_CLIP_STORE_ROOT } from '../constants/highlight-delivery.constants';
import { HighlightDeliveryModule } from '../highlight-delivery.module';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const SECRET = 'unit-test-signing-value-0123456789-abcdef';
const BODY = '0123456789';

const jobs = new FakeTable('job');
const clips = new FakeTable('clip');
const assets = new FakeTable('asset');
/** The fake table filters rows but not a nested `select`, so ready renditions are filtered here. */
const prisma = {
  highlightClip: {
    findFirst: async (args: { where: FakeRow; select: { renditions: { where: FakeRow } } }) => {
      const row = clips.rows.find((clip) => fakeMatches(clip, args.where));
      if (row === undefined) return null;
      const renditions = (row['renditions'] as FakeRow[]).filter((rendition) =>
        fakeMatches(rendition, args.select.renditions.where),
      );
      return { ...row, renditions };
    },
    count: async (args: { where: FakeRow }) =>
      clips.rows.filter((row) => fakeMatches(row, args.where)).length,
  },
  highlightAsset: assets,
};

const lookups: string[] = [];

/** The app's global guard in short: a public route passes, every other needs a user. */
class TestAuthGuard implements CanActivate {
  private readonly reflector = new Reflector();

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    const http = context.switchToHttp().getRequest<{
      headers: Record<string, string>;
      user?: unknown;
    }>();
    const id = http.headers['x-user'];
    if (!id) throw new UnauthorizedException();
    http.user = { id, role: 'VIEWER' };
    return true;
  }
}

@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: prismaDouble(prisma) },
    {
      provide: ENTITLEMENTS_ADAPTER,
      useValue: {
        getEntitlements: async (userId: string) => {
          lookups.push(userId);
          return {
            isAdmin: false,
            permissions: userId === 'nobody' ? [] : [Permission.HIGHLIGHTS_USE],
          };
        },
      },
    },
  ],
  exports: [PrismaService, ENTITLEMENTS_ADAPTER],
})
class InfrastructureStubModule {}

let app: INestApplication;
let root: string;
let port: number;
let job: FakeRow;
let clip: FakeRow;

beforeAll(async () => {
  vi.spyOn(AppConfig, 'jwtSecret').mockReturnValue(SECRET);
  root = await mkdtemp(join(tmpdir(), 'wp8-routes-'));
  const moduleRef = await Test.createTestingModule({
    imports: [InfrastructureStubModule, HighlightDeliveryModule],
    providers: [{ provide: APP_GUARD, useClass: TestAuthGuard }],
  })
    .overrideProvider(HIGHLIGHT_CLIP_STORE_ROOT)
    .useValue(root)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  await app.listen(0);
  port = (app.getHttpServer().address() as AddressInfo).port;
});

afterAll(async () => {
  await app.close();
  await rm(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

beforeEach(async () => {
  for (const table of [jobs, clips, assets]) table.rows.length = 0;
  job = jobs.add({
    id: 'job1',
    userId: 'alice',
    status: 'RUNNING',
    clipsExpireAt: null,
    resultsWipedAt: null,
  });
  await mkdir(join(root, 'clips', 'job1'), { recursive: true });
  await writeFile(join(root, 'clips', 'job1', 'r1-g1.mp4'), BODY);
  assets.add({
    id: 'video1',
    jobId: 'job1',
    kind: 'CLIP_VIDEO',
    relativePath: 'clips/job1/r1-g1.mp4',
    bytes: 10n,
    sha256: 'abc123',
    createdAt: new Date('2026-12-11T08:00:00.000Z'),
    deletedAt: null,
    expiresAt: null,
  });
  clip = clips.add({
    id: 'clip1',
    jobId: 'job1',
    rank: 0,
    title: 'لقطة "رائعة"',
    status: 'READY',
    job,
    renditions: [
      {
        aspect: 'PORTRAIT',
        renderVersion: 1,
        status: 'READY',
        videoAssetId: 'video1',
        thumbnailAssetId: null,
        captionsAssetId: null,
      },
    ],
  });
});

type Reply = { status: number; headers: Record<string, string>; body: string };

function call(
  method: string,
  path: string,
  options: { user?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<Reply> {
  const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          ...(options.user === undefined ? {} : { 'x-user': options.user }),
          ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
          ...options.headers,
        },
      },
      (incoming) => {
        const chunks: Buffer[] = [];
        incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
        incoming.on('end', () =>
          resolve({
            status: incoming.statusCode ?? 0,
            headers: incoming.headers as Record<string, string>,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    outgoing.on('error', reject);
    outgoing.end(payload);
  });
}

const VIDEO = { kind: 'VIDEO', aspect: 'PORTRAIT', disposition: 'ATTACHMENT' };

function askToken(user = 'alice', body: unknown = VIDEO, clipId = 'clip1'): Promise<Reply> {
  return call('POST', `/highlights/clips/${clipId}/media-tokens`, { user, body });
}

/** The path of a fresh link, as the app serves it without the global prefix. */
async function link(body: unknown = VIDEO): Promise<string> {
  const reply = await askToken('alice', body);
  expect(reply.status).toBe(200);
  const { url } = JSON.parse(reply.body) as { url: string };
  expect(url.startsWith('/api/v1/highlights/media/')).toBe(true);
  return url.slice('/api/v1'.length);
}

const errorCode = (reply: Reply): string =>
  (JSON.parse(reply.body) as { errorCode: string }).errorCode;

describe('POST /highlights/clips/:id/media-tokens', () => {
  it.each([
    ['INLINE', 10],
    ['ATTACHMENT', 60],
  ])('gives the owner an %s link for %d minutes', async (disposition, minutes) => {
    const before = Date.now();
    const reply = await askToken('alice', { ...VIDEO, disposition });
    expect(reply.status).toBe(200);
    expect(reply.headers['cache-control']).toBe('private, no-store');
    const { expiresAt } = JSON.parse(reply.body) as { expiresAt: string };
    expect(Date.parse(expiresAt) - before).toBeGreaterThan((minutes - 1) * 60_000);
    expect(Date.parse(expiresAt) - before).toBeLessThanOrEqual(minutes * 60_000 + 5000);
  });

  it('is a 404 for another user, the same as for a missing clip', async () => {
    const foreign = await askToken('bob');
    const missing = await askToken('alice', VIDEO, 'clip-unknown');
    expect(foreign.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(foreign.body).toBe(missing.body);
  });

  // Design 19: people keep and download what they made, with or without the feature permission.
  // Ownership alone decides: another user, permission or not, gets a 404.
  it('needs a signed-in owner and no feature permission', async () => {
    await expect(
      call('POST', '/highlights/clips/clip1/media-tokens', { body: VIDEO }),
    ).resolves.toMatchObject({ status: 401 });
    await expect(askToken('nobody')).resolves.toMatchObject({ status: 404 });
  });

  it.each([
    ['a deleting job', () => (job['status'] = 'DELETING')],
    ['a deleted clip', () => (clip['status'] = 'DELETED')],
    ['an expired clip', () => (clip['status'] = 'EXPIRED')],
  ])('is a 404 for %s', async (_label, change) => {
    change();
    await expect(askToken()).resolves.toMatchObject({ status: 404 });
  });

  it.each([
    ['a shape that was not rendered', { ...VIDEO, aspect: 'LANDSCAPE' }],
    ['a file the rendition does not have', { ...VIDEO, kind: 'THUMBNAIL' }],
  ])('says %s is not ready', async (_label, body) => {
    const reply = await askToken('alice', body);
    expect(reply.status).toBe(409);
    expect(errorCode(reply)).toBe('HIGHLIGHT_CLIP_NOT_READY');
  });

  it.each([
    ['a deleted file', { deletedAt: new Date() }],
    ['a file already due', { expiresAt: new Date(Date.now() - 1000) }],
    ['a file of another job', { jobId: 'job2' }],
    ['a file of another kind', { kind: 'SOURCE' }],
  ])('gives no link to %s', async (_label, change) => {
    Object.assign(assets.rows[0]!, change);
    await expect(askToken()).resolves.toMatchObject({ status: 409 });
  });

  it.each([{}, { ...VIDEO, extra: 1 }, { ...VIDEO, kind: 'SOURCE' }])(
    'refuses the body %j',
    async (body) => {
      await expect(askToken('alice', body)).resolves.toMatchObject({ status: 400 });
    },
  );
});

describe('GET /highlights/media/:token', () => {
  it('sends the file with no session, uncached and unsniffed', async () => {
    const reply = await call('GET', await link());
    expect(reply.status).toBe(200);
    expect(reply.body).toBe(BODY);
    expect(reply.headers).toMatchObject({
      'content-type': 'video/mp4',
      'content-length': '10',
      'accept-ranges': 'bytes',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    expect(reply.headers['content-disposition']).toContain('attachment; filename=');
    expect(reply.headers['content-disposition']).toContain("filename*=UTF-8''%D9%84");
  });

  it('plays inline when asked to', async () => {
    const reply = await call('GET', await link({ ...VIDEO, disposition: 'INLINE' }));
    expect(reply.headers['content-disposition']).toContain('inline; ');
  });

  it('serves one range, and says when a range is past the end', async () => {
    const path = await link();
    const part = await call('GET', path, { headers: { range: 'bytes=2-5' } });
    expect(part.status).toBe(206);
    expect(part.body).toBe('2345');
    expect(part.headers).toMatchObject({ 'content-range': 'bytes 2-5/10', 'content-length': '4' });
    const past = await call('GET', path, { headers: { range: 'bytes=10-' } });
    expect(past.status).toBe(416);
    expect(past.headers['content-range']).toBe('bytes */10');
    expect(past.body).toBe('');
  });

  it('resumes an interrupted download with the validator it was given', async () => {
    const path = await link();
    const first = await call('GET', path);
    expect(first.headers['etag']).toBe('"abc123"');
    expect(first.headers['last-modified']).toBe('Fri, 11 Dec 2026 08:00:00 GMT');
    for (const ifRange of ['"abc123"', 'Fri, 11 Dec 2026 08:00:00 GMT']) {
      const rest = await call('GET', path, {
        headers: { range: 'bytes=6-', 'if-range': ifRange },
      });
      expect(rest.status).toBe(206);
      expect(rest.body).toBe('6789');
      expect(rest.headers['content-range']).toBe('bytes 6-9/10');
    }
  });

  it.each(['"another-file"', 'W/"abc123"', 'Thu, 10 Dec 2026 08:00:00 GMT'])(
    'sends the whole file when If-Range is %s',
    async (ifRange) => {
      const reply = await call('GET', await link(), {
        headers: { range: 'bytes=6-', 'if-range': ifRange },
      });
      expect(reply.status).toBe(200);
      expect(reply.body).toBe(BODY);
    },
  );

  it('looks up no entitlement: there is no feature or plan gate', async () => {
    const path = await link();
    lookups.length = 0;
    await call('GET', path);
    expect(lookups).toEqual([]);
  });

  it('refuses a changed token without saying why', async () => {
    const path = await link();
    const reply = await call('GET', `${path.slice(0, -3)}AAA`);
    expect(reply.status).toBe(403);
    expect(errorCode(reply)).toBe('HIGHLIGHT_MEDIA_TOKEN_INVALID');
    expect(reply.headers['cache-control']).toBe('private, no-store');
  });

  it.each([
    ['INLINE', 10],
    ['ATTACHMENT', 60],
  ])('stops an %s link working after %d minutes', async (disposition, minutes) => {
    const path = await link({ ...VIDEO, disposition });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + minutes * 60_000 + 1000 });
    try {
      await expect(call('GET', path)).resolves.toMatchObject({ status: 403 });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['the job is being deleted', () => (job['status'] = 'DELETING')],
    ['the clip is deleted', () => (clip['status'] = 'DELETED')],
    ['the clips expired', () => (job['clipsExpireAt'] = new Date(Date.now() - 1000))],
    ['the file is deleted', () => (assets.rows[0]!['deletedAt'] = new Date())],
    ['the job changed owner', () => (job['userId'] = 'bob')],
    [
      'the rendition is no longer ready',
      () => ((clip['renditions'] as FakeRow[])[0]!['status'] = 'EXPIRED'),
    ],
  ])('ends an issued link once %s', async (_label, change) => {
    const path = await link();
    change();
    await expect(call('GET', path)).resolves.toMatchObject({ status: 404 });
  });

  it('never sends a file that differs from its record', async () => {
    const path = await link();
    await writeFile(join(root, 'clips', 'job1', 'r1-g1.mp4'), 'someone else wrote this');
    const reply = await call('GET', path);
    expect(reply.status).toBe(404);
    expect(reply.body).not.toContain('someone else');
  });
});

// ADR-249: results can be downloaded until `clipsExpireAt` and not one moment longer, whether or
// not the wipe has removed the files yet.
describe('the two-hour download time, with a fake clock', () => {
  const DEADLINE = new Date('2026-12-01T12:00:00.000Z');
  const at = (offsetMs: number): void => {
    vi.setSystemTime(new Date(DEADLINE.getTime() + offsetMs));
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: DEADLINE.getTime() - 60_000 });
    job['status'] = 'COMPLETED';
    job['clipsExpireAt'] = DEADLINE;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives a link that never outlives the deadline', async () => {
    const reply = await askToken();
    expect(reply.status).toBe(200);
    expect((JSON.parse(reply.body) as { expiresAt: string }).expiresAt).toBe(
      DEADLINE.toISOString(),
    );
  });

  it('serves a link one millisecond before the deadline, files and all', async () => {
    const path = await link();
    at(-1);
    await expect(call('GET', path)).resolves.toMatchObject({ status: 200, body: BODY });
  });

  it('refuses the signed link at the deadline although the file is still on disk', async () => {
    const path = await link();
    at(0);
    const reply = await call('GET', path);
    expect(reply.status).toBe(403);
    expect(reply.body).not.toContain(BODY);
    const range = await call('GET', path, { headers: { range: 'bytes=2-5' } });
    expect(range.status).toBe(403);
  });

  it('refuses a link signed before the deadline was known, on the database alone', async () => {
    // Issued while the job ran: ten full minutes, past the deadline it got when it finished.
    job['clipsExpireAt'] = null;
    job['status'] = 'RUNNING';
    const path = await link();
    job['status'] = 'COMPLETED';
    job['clipsExpireAt'] = DEADLINE;
    at(0);
    await expect(call('GET', path)).resolves.toMatchObject({ status: 404 });
  });

  it('says why when the owner asks for a new link at or after the deadline', async () => {
    at(0);
    const reply = await askToken();
    expect(reply.status).toBe(410);
    expect(errorCode(reply)).toBe('HIGHLIGHT_RESULTS_EXPIRED');
  });

  it("tells another user nothing about an expired job's clips", async () => {
    at(1);
    await expect(askToken('bob')).resolves.toMatchObject({ status: 404 });
  });

  it('stays expired once wiped, even before the stored deadline', async () => {
    job['resultsWipedAt'] = new Date();
    await expect(askToken()).resolves.toMatchObject({ status: 410 });
  });
});
