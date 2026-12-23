// The routes a sibling service hands finished files to, over HTTP: real controller, token guard, body
// check, FilesService and security pipeline. Only clamd, the database and the reading jobs are made up.

import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { FilesInternalController } from '../controllers/files-internal.controller';
import { FileSecurityManager } from '../managers/file-security.manager';
import { FileChunksRepository } from '../repositories/file-chunks.repository';
import { FilesRepository } from '../repositories/files.repository';
import { FilesService } from '../services/files.service';
import { TranscriptionChunkService } from '../services/transcription-chunk.service';
import { VideoFramesService } from '../services/video-frames.service';

const TOKEN = 'a-test-inter-service-token-that-is-long-enough';
const DAY_MS = 86_400_000;
const state = vi.hoisted(() => ({ storagePath: '' }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      INTER_SERVICE_AUTH_TOKEN: 'a-test-inter-service-token-that-is-long-enough',
      FILE_RETENTION_DAYS: 7,
      FILE_STORAGE_PATH: state.storagePath,
    }),
  },
}));

type Row = Record<string, unknown> & { id: string };

const rows = new Map<string, Row>();
const processFile = vi.fn(() => Promise.resolve());
const repository = {
  create: async (data: Record<string, unknown>) => {
    const row: Row = {
      ingestionStatus: 'PENDING',
      extractionError: null,
      provenance: null,
      ...data,
      id: `file-${String(rows.size + 1)}`,
      updatedAt: new Date(),
    };
    rows.set(row.id, row);
    return row;
  },
  findById: async (id: string) => rows.get(id) ?? null,
  findRowById: async (id: string) => rows.get(id) ?? null,
  hasStoredContent: async () => true,
};

const box = (brand: string): Buffer =>
  Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from(`ftyp${brand}\0\0\0\0isom`)]);
const M4A = box('M4A ');
const MP3 = Buffer.from('ID3\u0004\0\0\0\0\0\0');
const MP4 = box('isom');
// Exactly what live-service's PlatformMediaService builds.
const PROVENANCE = { origin: 'platform', platform: 'YOUTUBE', sourceHash: '0123456789abcdef' };

let app: NestExpressApplication;
let base = '';

beforeAll(async () => {
  state.storagePath = mkdtempSync(join(tmpdir(), 'claw-sibling-media-'));
  const security = new FileSecurityManager({
    scan: async () => ({ clean: true, reason: 'OK' }),
  } as never);
  const files = new FilesService(
    repository as never,
    {} as never,
    { publish: () => Promise.resolve() } as never,
    security,
    {} as never,
    { processFile } as never,
    {} as never,
  );
  const moduleRef = await Test.createTestingModule({
    controllers: [FilesInternalController],
    providers: [
      { provide: FilesService, useValue: files },
      { provide: FilesRepository, useValue: repository },
      { provide: FileChunksRepository, useValue: {} },
      { provide: VideoFramesService, useValue: {} },
      { provide: TranscriptionChunkService, useValue: {} },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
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
  processFile.mockClear();
});

const headers = { 'content-type': 'application/json', Authorization: `Service ${TOKEN}` };

async function post(route: string, body: Record<string, unknown>) {
  const response = await fetch(`${base}/${route}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

async function read(path: string): Promise<Record<string, unknown>> {
  const response = await fetch(`${base}/${path}`, { headers });
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

const handBack = (filename: string, mimeType: string, bytes: Buffer, extra: object = {}) =>
  post(`store-generated-${mimeType.startsWith('video/') ? 'video' : 'audio'}`, {
    userId: 'user-1',
    filename,
    mimeType,
    base64Data: bytes.toString('base64'),
    ...extra,
  });

describe('platform media handed back by live-service', () => {
  it.each([
    ['youtube-01234567.mp3', 'audio/mpeg', MP3],
    ['youtube-01234567.m4a', 'audio/mp4', M4A],
    ['youtube-01234567.mp4', 'video/mp4', MP4],
  ])(
    '%s is kept with its origin and never read on the user’s credit',
    async (name, mime, bytes) => {
      const stored = await handBack(name, mime, bytes, { provenance: PROVENANCE });

      expect(stored).toEqual({ status: 201, body: { fileId: 'file-1' } });
      expect(rows.get('file-1')).toMatchObject({
        mimeType: mime,
        ingestionStatus: 'COMPLETED',
        provenance: PROVENANCE,
      });

      // The file is attached to a later message: opening it must not start the paid job either.
      const content = await read('file-1/content?userId=user-1');
      expect(content['ingestionStatus']).toBe('COMPLETED');
      expect(content['extractedText']).toMatch(/not read or transcribed/);
      expect((await read('file-1/ingestion-state?userId=user-1'))['ingestionStatus']).toBe(
        'COMPLETED',
      );
      expect(processFile).not.toHaveBeenCalled();
    },
  );

  it('tells a sibling service the origin and the time the file goes away', async () => {
    await handBack('a.m4a', 'audio/mp4', M4A, { provenance: PROVENANCE });

    const metadata = await read('metadata-internal/file-1');

    expect(metadata).toMatchObject({ userId: 'user-1', provenance: PROVENANCE });
    const days = (Date.parse(String(metadata['retentionExpiresAt'])) - Date.now()) / DAY_MS;
    expect(Math.round(days)).toBe(7);
  });

  it.each([
    { origin: 'somewhere' },
    { origin: 'platform', url: 'https://youtu.be/x' },
    { origin: 'platform', platform: 'x'.repeat(129) },
    'platform',
  ])('refuses the origin %j and stores nothing', async (provenance) => {
    expect((await handBack('a.mp3', 'audio/mpeg', MP3, { provenance })).status).toBe(400);
    expect(rows.size).toBe(0);
  });

  it('refuses a sound file whose bytes are not the type it names', async () => {
    const stored = await handBack('a.m4a', 'audio/mp4', MP3, { provenance: PROVENANCE });

    expect(stored.status).toBe(422);
    expect(rows.size).toBe(0);
  });

  it('media we made ourselves stays as it was: no origin, its own text, read when first used', async () => {
    await handBack('reply.mp3', 'audio/mpeg', MP3, { transcript: 'Hello.' });
    await handBack('clip.mp4', 'video/mp4', MP4);

    expect(rows.get('file-1')).toMatchObject({ extractedText: 'Hello.', provenance: null });
    expect(rows.get('file-2')).toMatchObject({ extractedText: null, provenance: null });
  });
});

describe('files file-generation writes', () => {
  const stl = (triangles: number, extraBytes = 0): Buffer => {
    const bytes = Buffer.alloc(84 + triangles * 50 + extraBytes);
    bytes.write('ClawAI binary STL, units: mm');
    bytes.writeUInt32LE(triangles, 80);
    return bytes;
  };
  const store = (mimeType: string, bytes: Buffer, extra: object = {}) =>
    post('store-image', {
      userId: 'user-1',
      filename: 'part.stl',
      mimeType,
      base64Data: bytes.toString('base64'),
      ...extra,
    });

  // The sender deletes the file itself. If it dies before it wrote the id down, the daily sweep does.
  it('goes away when its maker says, and never later than the plan of every file', async () => {
    const soon = new Date(Date.now() + 3_600_000);
    const late = new Date(Date.now() + 365 * DAY_MS);

    await store('model/stl', stl(1), { expiresAt: soon.toISOString() });
    await store('model/stl', stl(1), { expiresAt: late.toISOString() });
    await store('model/stl', stl(1));

    expect(rows.get('file-1')?.['retentionExpiresAt']).toEqual(soon);
    for (const id of ['file-2', 'file-3']) {
      const days = (Number(rows.get(id)?.['retentionExpiresAt']) - Date.now()) / DAY_MS;
      expect(Math.round(days)).toBe(7);
    }
  });

  it.each(['tomorrow', '', 5])('refuses the end time %j and stores nothing', async (expiresAt) => {
    expect((await store('model/stl', stl(1), { expiresAt })).status).toBe(400);
    expect(rows.size).toBe(0);
  });

  it.each([
    ['a binary mesh', stl(12)],
    ['a text mesh', Buffer.from('solid part\n facet normal 0 0 1\n  outer loop\nendsolid part\n')],
  ])('keeps %s, and what a model is shown says it was not read', async (_name, bytes) => {
    expect(await store('model/stl', bytes)).toEqual({ status: 201, body: { fileId: 'file-1' } });
    expect(rows.get('file-1')).toMatchObject({ mimeType: 'model/stl' });
    expect(rows.get('file-1')?.['extractedText']).toMatch(/not read/);
  });

  it.each([
    [
      'words',
      Buffer.from('solid advice, in a plain text file that is long enough to hold a header'),
    ],
    ['a program', Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200)])],
    ['a mesh with no triangle', stl(0)],
    ['a mesh with something behind it', stl(2, 4)],
    ['a mesh that was cut', stl(3).subarray(0, 200)],
  ])('refuses %s named as a mesh', async (_name, bytes) => {
    expect((await store('model/stl', bytes)).status).toBe(422);
    expect(rows.size).toBe(0);
  });
});
