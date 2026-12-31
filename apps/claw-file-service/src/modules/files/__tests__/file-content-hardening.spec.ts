// Track F2 (2026-12-03), audit findings G4, G5, G8, driven through the REAL routes over HTTP: the real
// controllers, exception filter, FilesService, FileSecurityManager and the real storage directory. Only the
// database (an in-memory repository) and clamd (always clean: this spec is about what the OTHER checks do) are fakes.
//
//  G4  an SVG is never served inline, a published copy is never an SVG or any non-raster image.
//  G5  two uploads that share a millisecond and a sanitised name get two files, neither overwrites the other.
//  G8  a .docx / .xlsx / .pptx with a macro project or an external non-hyperlink relationship is refused.

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Test } from '@nestjs/testing';
import { type NestExpressApplication } from '@nestjs/platform-express';
import JSZip from 'jszip';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ClamScanOutcome } from '../../../common/enums/clam-scan-outcome.enum';
import { FilesController } from '../controllers/files.controller';
import { FilesInternalController } from '../controllers/files-internal.controller';
import { ChunkedUploadManager } from '../managers/chunked-upload.manager';
import { createDefaultSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { FileSecurityManager } from '../managers/file-security.manager';
import { FileChunksRepository } from '../repositories/file-chunks.repository';
import { FilesRepository } from '../repositories/files.repository';
import { FilesService } from '../services/files.service';
import { TranscriptionChunkService } from '../services/transcription-chunk.service';
import { TranscriptionReadService } from '../services/transcription-read.service';
import { VideoCancellationService } from '../services/video-cancellation.service';
import { VideoFramesService } from '../services/video-frames.service';

const TOKEN = 'a-test-inter-service-token-that-is-long-enough';
const state = vi.hoisted(() => ({ storagePath: '' }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CLAMAV_ENABLED: true,
      INTER_SERVICE_AUTH_TOKEN: 'a-test-inter-service-token-that-is-long-enough',
      FILE_RETENTION_DAYS: 0,
      FILE_STORAGE_PATH: state.storagePath,
    }),
  },
}));

type Row = Record<string, unknown> & { id: string; storagePath: string; userId: string };
const rows = new Map<string, Row>();
let nextId = 1;
const repository = {
  create: vi.fn(async (data: Record<string, unknown>): Promise<Row> => {
    const row = { id: `file-${String(nextId++)}`, ...data } as Row;
    rows.set(row.id, row);
    return row;
  }),
  findById: vi.fn(async (id: string) => rows.get(id) ?? null),
};

// A real 1x1 PNG and a hostile SVG (script, handler, external reference, foreignObject).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(document.domain)</script>' +
    '<foreignObject><iframe src="https://evil.example/"/></foreignObject></svg>',
);
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const office = async (extra: Record<string, string | Buffer>): Promise<Buffer> => {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  );
  zip.file(
    'word/document.xml',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>',
  );
  for (const [name, body] of Object.entries(extra)) {
    zip.file(name, body);
  }
  return zip.generateAsync({ type: 'nodebuffer' });
};
const relationships = (item: string): string =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${item}</Relationships>`;

let app: NestExpressApplication;
let baseUrl = '';

beforeAll(async () => {
  state.storagePath = mkdtempSync(join(tmpdir(), 'claw-content-hardening-'));
  const clamav = {
    scan: vi
      .fn()
      .mockResolvedValue({ clean: true, outcome: ClamScanOutcome.CLEAN, reason: 'clean' }),
  };
  const security = new FileSecurityManager(clamav as never);
  const filesService = new FilesService(
    repository as never,
    {} as never,
    { publish: vi.fn() } as never,
    security,
    new ChunkedUploadManager(createDefaultSettingsReader(), new FileMediaMetricsService()),
    { processFile: vi.fn().mockResolvedValue(undefined) } as never,
    {} as never,
  );
  const moduleRef = await Test.createTestingModule({
    controllers: [FilesController, FilesInternalController],
    providers: [
      { provide: FilesService, useValue: filesService },
      { provide: VideoCancellationService, useValue: {} },
      { provide: TranscriptionReadService, useValue: {} },
      { provide: TranscriptionChunkService, useValue: {} },
      { provide: FileChunksRepository, useValue: {} },
      { provide: FilesRepository, useValue: repository },
      { provide: VideoFramesService, useValue: {} },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  app.useBodyParser('json', { limit: '75mb' });
  app.use((request: { user?: unknown }, _response: unknown, next: () => void) => {
    request.user = { id: 'user-1' };
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new GlobalExceptionFilter());
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${String((app.getHttpServer() as { address: () => AddressInfo }).address().port)}/api/v1`;
});

afterAll(async () => {
  await app.close();
  rmSync(state.storagePath, { recursive: true, force: true });
});

beforeEach(() => {
  rows.clear();
  nextId = 1;
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

const service = { Authorization: `Service ${TOKEN}` };
const upload = async (filename: string, mimeType: string, bytes: Buffer) => {
  const response = await fetch(`${baseUrl}/files/upload`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      filename,
      mimeType,
      sizeBytes: bytes.length,
      content: bytes.toString('base64'),
    }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};
const download = (path: string, headers: Record<string, string> = {}) =>
  fetch(`${baseUrl}${path}`, { headers });
const publishCopy = (sourceFileId: string, ownerUserId: string | undefined = 'user-1') =>
  fetch(`${baseUrl}/internal/files/publish-copy`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...service },
    body: JSON.stringify({ sourceFileId, ownerUserId }),
  });

describe('G4: an SVG is never rendered from our origin', () => {
  it('serves an uploaded SVG as an attachment, never inline, on the owner and the service routes', async () => {
    const stored = await upload('logo.svg', 'image/svg+xml', SVG);
    expect(stored.status).toBe(201);
    const id = stored.body['id'] as string;

    for (const [path, headers] of [
      [`/files/download/${id}`, {}],
      [`/internal/files/download-internal/${id}`, service],
      [`/internal/files/download/${id}`, service],
    ] as const) {
      const response = await download(path, headers);
      expect(response.status, path).toBe(200);
      expect(response.headers.get('content-disposition'), path).toMatch(/^attachment/u);
      expect(response.headers.get('x-content-type-options'), path).toBe('nosniff');
      expect(Buffer.from(await response.arrayBuffer()).equals(SVG)).toBe(true);
    }
  });

  it('still shows a raster image inline (the chat thumbnail and the share page need that)', async () => {
    const stored = await upload('photo.png', 'image/png', PNG);
    const response = await download(`/files/download/${String(stored.body['id'])}`);
    expect(response.headers.get('content-disposition')).toMatch(/^inline/u);
    expect(response.headers.get('content-type')).toBe('image/png');
  });

  it('refuses to make a published copy of an SVG, and of any image that is not a raster', async () => {
    const svg = await upload('logo.svg', 'image/svg+xml', SVG);
    const png = await upload('photo.png', 'image/png', PNG);
    const createsBefore = repository.create.mock.calls.length;

    const refused = await publishCopy(String(svg.body['id']));
    expect(refused.status).toBe(200);
    expect(await refused.text()).toBe('');
    expect(repository.create.mock.calls.length).toBe(createsBefore);

    // A row can hold a type a parser or the store routes gave it: only the allow-list may be copied.
    rows.set('odd', {
      ...(rows.get(String(png.body['id'])) as Row),
      id: 'odd',
      mimeType: 'image/x-icon',
    });
    expect(await (await publishCopy('odd')).text()).toBe('');

    const copied = await publishCopy(String(png.body['id']));
    const body = (await copied.json()) as { fileId: string; mimeType: string };
    expect(body.mimeType).toBe('image/png');
    expect(repository.create.mock.calls.length).toBe(createsBefore + 1);
  });
});

describe('a public share copies only its owner’s own pictures', () => {
  it('refuses a picture of another account, and a request that names no owner', async () => {
    const png = await upload('private.png', 'image/png', PNG);
    const createsBefore = repository.create.mock.calls.length;

    expect(await (await publishCopy(String(png.body['id']), 'user-2')).text()).toBe('');
    expect((await publishCopy(String(png.body['id']), '')).status).toBe(400);

    expect(repository.create.mock.calls.length).toBe(createsBefore);
  });
});

describe('G5: a stored file is never overwritten by another upload', () => {
  it('gives two same-millisecond, same-name uploads two paths and keeps both files', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T10:00:00.000Z'));

    const [first, second] = await Promise.all([
      upload('report.txt', 'text/plain', Buffer.from('alice secret')),
      upload('report.txt', 'text/plain', Buffer.from('bob secret')),
    ]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);

    const firstPath = first.body['storagePath'] as string;
    const secondPath = second.body['storagePath'] as string;
    expect(firstPath).not.toBe(secondPath);
    expect(readFileSync(firstPath, 'utf8')).toBe('alice secret');
    expect(readFileSync(secondPath, 'utf8')).toBe('bob secret');
  });

  it('keeps a stored name inside the filesystem limit for the longest accepted file name', async () => {
    const stored = await upload(`${'a'.repeat(250)}.txt`, 'text/plain', Buffer.from('x'));
    expect(stored.status).toBe(201);
    expect(existsSync(stored.body['storagePath'] as string)).toBe(true);
  });

  it('gives two published copies of one image two files', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T10:00:00.000Z'));
    const stored = await upload('photo.png', 'image/png', PNG);
    const [one, two] = await Promise.all([
      publishCopy(String(stored.body['id'])).then((r) => r.json() as Promise<{ fileId: string }>),
      publishCopy(String(stored.body['id'])).then((r) => r.json() as Promise<{ fileId: string }>),
    ]);
    const paths = [one.fileId, two.fileId].map((id) => rows.get(id)?.storagePath);
    expect(new Set(paths).size).toBe(2);
  });
});

describe('G8: an Office package with a macro or a fetch-on-open relationship is refused', () => {
  const refusedWith = (hit: { status: number; body: Record<string, unknown> }, reason: string) => {
    expect(hit.status).toBe(422);
    expect(hit.body['code']).toBe('FILE_SECURITY_CHECK_FAILED');
    expect(hit.body['reasonCodes']).toEqual(['ooxml_package', reason]);
  };

  it('accepts a clean .docx', async () => {
    const hit = await upload('letter.docx', DOCX_MIME, await office({}));
    expect(hit.status).toBe(201);
  });

  it('accepts a .docx whose only external relationship is a hyperlink', async () => {
    const hit = await upload(
      'links.docx',
      DOCX_MIME,
      await office({
        'word/_rels/document.xml.rels': relationships(
          `<Relationship Id="r1" Type="${REL}/hyperlink" Target="https://example.org/" TargetMode="External"/>`,
        ),
      }),
    );
    expect(hit.status).toBe(201);
  });

  it('refuses a .docx that carries a macro project, and an .xlsx too', async () => {
    refusedWith(
      await upload(
        'macro.docx',
        DOCX_MIME,
        await office({ 'word/vbaProject.bin': Buffer.from([0xd0, 0xcf]) }),
      ),
      'ooxml_macro_project',
    );
    refusedWith(
      await upload(
        'macro.xlsx',
        XLSX_MIME,
        await office({ 'xl/vbaProject.bin': Buffer.from([0xd0, 0xcf]) }),
      ),
      'ooxml_macro_project',
    );
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('refuses a .docx with an external attached template (the remote-template trick)', async () => {
    refusedWith(
      await upload(
        'template.docx',
        DOCX_MIME,
        await office({
          'word/_rels/settings.xml.rels': relationships(
            `<Relationship Id="r1" Type="${REL}/attachedTemplate" Target="https://evil.example/t.dotm" TargetMode="External"/>`,
          ),
        }),
      ),
      'ooxml_external_relationship',
    );
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('refuses a .docx that is a ZIP in name only: Office may open what this service cannot read', async () => {
    const hollow = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(40, 1)]);
    refusedWith(await upload('hollow.docx', DOCX_MIME, hollow), 'ooxml_package_unreadable');
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('does not accept the macro-enabled types at all', async () => {
    const hit = await upload(
      'macro.docm',
      'application/vnd.ms-word.document.macroEnabled.12',
      await office({}),
    );
    expect(hit.status).toBeGreaterThanOrEqual(400);
    expect(repository.create).not.toHaveBeenCalled();
  });
});
