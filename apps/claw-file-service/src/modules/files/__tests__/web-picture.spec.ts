// ADR-359: the picture of a cited web page, over HTTP: real controller, token guard, body check, service,
// FilesService and security pipeline. Only clamd, the database, the convert worker and (except in the
// private-address test) the download are made up.
import { mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CachedSettingsReader } from '@claw/shared-settings';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { FilesWebPictureInternalController } from '../controllers/files-web-picture-internal.controller';
import { uploadFileSchema } from '../dto/upload-file.dto';
import { FileSecurityManager } from '../managers/file-security.manager';
import { FilesService } from '../services/files.service';
import { WebPictureService } from '../services/web-picture.service';

const TOKEN = 'a-test-inter-service-token-that-is-long-enough';
const DAY_MS = 86_400_000;
const state = vi.hoisted(() => ({ storagePath: '', retentionDays: 0 }));
const outside = vi.hoisted(() => ({ sendJob: vi.fn(), downloadLink: vi.fn(), real: vi.fn() }));

vi.mock('@claw/shared-convert', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendJob: outside.sendJob,
}));
vi.mock('../../../common/utilities/link-download.utility', async (importOriginal) => {
  const actual = await importOriginal<{ downloadLink: (...input: unknown[]) => unknown }>();
  outside.real.mockImplementation(actual.downloadLink);
  return { ...actual, downloadLink: outside.downloadLink };
});
vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      INTER_SERVICE_AUTH_TOKEN: 'a-test-inter-service-token-that-is-long-enough',
      FILE_RETENTION_DAYS: state.retentionDays,
      FILE_STORAGE_PATH: state.storagePath,
      CONVERT_WORKER_URL: 'http://convert-worker:4023',
    }),
  },
}));

type Row = Record<string, unknown> & { id: string };
const rows = new Map<string, Row>();
const repository = {
  create: async (data: Record<string, unknown>) => {
    const row: Row = { ...data, id: `file-${String(rows.size + 1)}` };
    rows.set(row.id, row);
    return row;
  },
};

const picture = async (width: number, height: number): Promise<Buffer> =>
  sharp({ create: { width, height, channels: 3, background: '#336699' } })
    .jpeg()
    .toBuffer();

const scan = vi.fn();
let app: NestExpressApplication;
let base = '';
let photo: Buffer;
let copy: Buffer;

beforeAll(async () => {
  photo = await picture(800, 600);
  copy = await picture(640, 480);
  state.storagePath = mkdtempSync(join(tmpdir(), 'claw-web-picture-'));
  const files = new FilesService(
    repository as never,
    {} as never,
    { publish: () => Promise.resolve() } as never,
    new FileSecurityManager({ scan } as never),
    {} as never,
    {} as never,
    {} as never,
  );
  const settings = { get: (definition: { default: unknown }) => definition.default };
  const moduleRef = await Test.createTestingModule({
    controllers: [FilesWebPictureInternalController],
    providers: [
      WebPictureService,
      { provide: FilesService, useValue: files },
      { provide: CachedSettingsReader, useValue: settings },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useBodyParser('json', { limit: '5mb' });
  app.useGlobalFilters(new GlobalExceptionFilter());
  await app.listen(0, '127.0.0.1');
  const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
  base = `http://127.0.0.1:${String(port)}/internal/files`;
});

afterAll(async () => {
  await app.close();
  rmSync(state.storagePath, { recursive: true, force: true, maxRetries: 5 });
});

beforeEach(() => {
  rows.clear();
  state.retentionDays = 0;
  scan.mockReset().mockResolvedValue({ clean: true, reason: 'OK' });
  serve(photo);
  outside.sendJob.mockReset().mockImplementation(async (call: { outputDir: string }) => {
    const target = join(call.outputDir, '0.jpg');
    await writeFile(target, copy);
    return { header: { ok: true, outputs: [{ format: 'jpg' }] }, files: [target] };
  });
});

function serve(buffer: Buffer): void {
  outside.downloadLink.mockReset().mockResolvedValue({ ok: true, buffer });
}

async function post(route: string, body: Record<string, unknown>, token = TOKEN) {
  const response = await fetch(`${base}/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Service ${token}` },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}
const read = async (url = 'https://news.example/a.jpg') => post('read-web-picture', { url });

describe('read-web-picture', () => {
  it('scans the picture before the worker opens it, and hands back only the copy', async () => {
    const result = await read();

    expect(result).toEqual({
      status: 200,
      body: { ok: true, base64: copy.toString('base64'), width: 640, height: 480 },
    });
    expect(scan.mock.invocationCallOrder[0]).toBeLessThan(
      outside.sendJob.mock.invocationCallOrder[0] ?? 0,
    );
    expect(rows.size).toBe(0);
  });

  it('caps the download and asks the worker for a small JPEG', async () => {
    await read();

    expect(outside.downloadLink).toHaveBeenCalledWith('https://news.example/a.jpg', {
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 8_000,
    });
    const [call] = outside.sendJob.mock.calls[0] as [{ header: Record<string, unknown> }];
    expect(call.header).toMatchObject({
      engine: 'image',
      outputFormat: 'jpg',
      ops: [{ type: 'resize', width: 800, height: 800, fit: 'contain' }, { type: 'compress' }],
    });
  });

  it.each([
    ['an SVG with a script', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'],
    ['a web page dressed as a picture', '<!doctype html><html><script>1</script></html>'],
    ['a PDF', '%PDF-1.7 not a picture'],
  ])('refuses %s, whatever its address says', async (_label, text) => {
    serve(Buffer.from(text));

    expect((await read()).body).toEqual({ ok: false, miss: 'NOT_A_PICTURE' });
    expect(outside.sendJob).not.toHaveBeenCalled();
  });

  it.each([
    ['a tracking pixel', 1, 1],
    ['a thin banner', 1_200, 90],
  ])('skips %s', async (_label, width, height) => {
    serve(await picture(width, height));

    expect((await read()).body).toEqual({ ok: false, miss: 'TOO_SMALL' });
    expect(outside.sendJob).not.toHaveBeenCalled();
  });

  it('skips a small file that unpacks to a huge picture, from its header alone', async () => {
    const bomb = await sharp({
      create: { width: 9_000, height: 9_000, channels: 3, background: '#000' },
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.length).toBeLessThan(5 * 1024 * 1024);
    serve(bomb);

    expect((await read()).body).toEqual({ ok: false, miss: 'TOO_LARGE' });
    expect(outside.sendJob).not.toHaveBeenCalled();
  });

  it('skips a picture over the download cap', async () => {
    outside.downloadLink.mockResolvedValue({ ok: false, code: 'TOO_LARGE' });

    expect((await read()).body).toEqual({ ok: false, miss: 'TOO_LARGE' });
  });

  it.each([
    ['is down', { clean: false, reason: 'down', outcome: 'unavailable' }],
    ['finds something', { clean: false, reason: 'Eicar FOUND' }],
  ])('opens nothing when the scanner %s', async (_label, verdict) => {
    scan.mockResolvedValue(verdict);

    expect((await read()).body).toEqual({ ok: false, miss: 'NOT_CLEAN' });
    expect(outside.sendJob).not.toHaveBeenCalled();
  });

  it('answers without a picture when the worker fails', async () => {
    outside.sendJob.mockRejectedValue(new Error('worker down'));

    expect((await read()).body).toEqual({ ok: false, miss: 'NOT_CONVERTED' });
  });

  it('never reaches a private address (the real download, no request arrives)', async () => {
    let requests = 0;
    const inside = createServer((_request, response) => {
      requests += 1;
      response.setHeader('content-type', 'image/jpeg');
      response.end(photo);
    });
    await new Promise<void>((resolve) => {
      inside.listen(0, '127.0.0.1', resolve);
    });
    const { port } = inside.address() as AddressInfo;
    outside.downloadLink.mockImplementation(outside.real);
    try {
      for (const url of [
        `http://127.0.0.1:${String(port)}/a.jpg`,
        `http://localhost:${String(port)}/a.jpg`,
        `http://[::1]:${String(port)}/a.jpg`,
        'http://169.254.169.254/latest/meta-data/',
      ]) {
        const { body } = await read(url);
        expect(body, url).toEqual({ ok: false, miss: 'UNREACHABLE' });
      }
    } finally {
      inside.close();
    }
    expect(requests).toBe(0);
    expect(scan).not.toHaveBeenCalled();
  });

  it('refuses a caller without the service token', async () => {
    const url = 'https://news.example/a.jpg';
    expect((await post('read-web-picture', { url }, 'not-the-token')).status).toBe(401);
    expect(outside.downloadLink).not.toHaveBeenCalled();
  });
});

describe('store-web-picture', () => {
  const body = () => ({ userId: 'user-1', base64: copy.toString('base64') });

  it('keeps the copy, scanned again, in no file list and for 30 days', async () => {
    expect(await post('store-web-picture', body())).toEqual({
      status: 201,
      body: { fileId: 'file-1' },
    });
    expect(scan).toHaveBeenCalledTimes(1);
    const row = rows.get('file-1');
    expect(row).toMatchObject({
      userId: 'user-1',
      mimeType: 'image/jpeg',
      purpose: 'WEB_PICTURE',
      ingestionStatus: 'COMPLETED',
    });
    const left = (row?.['retentionExpiresAt'] as Date).getTime() - Date.now();
    expect(left).toBeGreaterThan(29 * DAY_MS);
    expect(left).toBeLessThanOrEqual(30 * DAY_MS);
  });

  it('expires sooner when every file of the server expires sooner', async () => {
    state.retentionDays = 7;
    await post('store-web-picture', body());

    const left = (rows.get('file-1')?.['retentionExpiresAt'] as Date).getTime() - Date.now();
    expect(left).toBeLessThanOrEqual(7 * DAY_MS);
  });

  it('stores nothing when the second scan refuses', async () => {
    scan.mockResolvedValue({ clean: false, reason: 'Eicar FOUND' });

    expect((await post('store-web-picture', body())).status).toBe(422);
    expect(rows.size).toBe(0);
  });

  it('refuses a caller without the service token', async () => {
    expect((await post('store-web-picture', body(), 'not-the-token')).status).toBe(401);
    expect(rows.size).toBe(0);
  });
});

describe('the public upload', () => {
  const upload = {
    filename: 'a.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 3,
    content: 'YWJj',
  };
  it('cannot give a file the hidden web picture purpose', () => {
    expect(uploadFileSchema.safeParse({ ...upload, purpose: 'LIBRARY' }).success).toBe(true);
    expect(uploadFileSchema.safeParse({ ...upload, purpose: 'WEB_PICTURE' }).success).toBe(false);
  });
});
