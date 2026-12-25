// ADR-262, owner order 2026-12-03: every byte anyone can hand file-service is scanned (ClamAV plus the
// multi-check pipeline) before ANY parser, ffprobe/ffmpeg, provider or storage touches it.
//
// This drives the REAL routes over HTTP (real controllers, guards, pipes, exception filter, the real
// FileSecurityManager and ClamavClient) against a FAKE clamd on a real socket. Only what runs AFTER the scan
// (parsers, ffmpeg workspace, provider walk, repositories) is a spy, so "refused" is proved by "the spy was
// never called", and each clean control proves the spy WOULD have been called.

import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import JSZip from 'jszip';
import { Test } from '@nestjs/testing';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { ClamavClient } from '../../../infrastructure/clamav/clamav.client';
import { extractTextFromPdf } from '../../../common/utilities/pdf-parser.utility';
import { extractTextFromDocument } from '../../../common/utilities/document-text.utility';
import { ArtifactsController } from '../../artifacts/controllers/artifacts.controller';
import { ArtifactsService } from '../../artifacts/services/artifacts.service';
import { PublishedArtifactsRepository } from '../../artifacts/repositories/published-artifacts.repository';
import { SCAN_ONLY_MAX_BASE64_LENGTH } from '../constants/byte-scan.constants';
import { FilesController } from '../controllers/files.controller';
import { FilesInternalController } from '../controllers/files-internal.controller';
import { FilesMediaInternalController } from '../controllers/files-media-internal.controller';
import { FileChunksRepository } from '../repositories/file-chunks.repository';
import { FilesRepository } from '../repositories/files.repository';
import { ChunkedUploadManager } from '../managers/chunked-upload.manager';
import { createDefaultSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { FileSecurityManager } from '../managers/file-security.manager';
import { TranscriptionChunkManager } from '../managers/transcription-chunk.manager';
import { TranscriptionMediaManager } from '../managers/transcription-media.manager';
import { TranscriptionReadManager } from '../managers/transcription-read.manager';
import { FilesService } from '../services/files.service';
import { TranscriptionChunkService } from '../services/transcription-chunk.service';
import { TranscriptionMediaService } from '../services/transcription-media.service';
import { TranscriptionReadService } from '../services/transcription-read.service';
import { VideoCancellationService } from '../services/video-cancellation.service';
import { VideoFramesService } from '../services/video-frames.service';
import { probeAudioSeconds } from '../utilities/audio-duration.utility';

const TOKEN = 'a-test-inter-service-token-that-is-long-enough';

const state = vi.hoisted(() => ({ clamPort: 0, storagePath: '' }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({
      CLAMAV_ENABLED: true,
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: state.clamPort,
      INTER_SERVICE_AUTH_TOKEN: 'a-test-inter-service-token-that-is-long-enough',
      FILE_RETENTION_DAYS: 0,
      FILE_STORAGE_PATH: state.storagePath,
      SCANNED_PDF_CHAR_THRESHOLD: 100,
      PUBLIC_SITE_URL: 'https://claw.example',
    }),
  },
}));
// A restarted clamd takes 90 s; the test must not.
vi.mock('../../../common/constants/clamav.constants', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  CLAMAV_SCAN_DEADLINE_MS: 100,
  CLAMAV_RETRY_BASE_DELAY_MS: 5,
  CLAMAV_RETRY_MAX_DELAY_MS: 10,
  CLAMAV_FAIL_FAST_WINDOW_MS: 1,
}));
vi.mock('../../../common/utilities/pdf-parser.utility', () => ({
  extractTextFromPdf: vi.fn(),
}));
vi.mock('../../../common/utilities/document-text.utility', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  extractTextFromDocument: vi.fn(),
}));
vi.mock('../utilities/audio-duration.utility', () => ({
  probeAudioSeconds: vi.fn(),
}));

// ---- the fake clamd ---------------------------------------------------------------------------------------

type ClamMode = 'OK' | 'FOUND' | 'GARBAGE';
const CLAM_REPLIES: Record<ClamMode, string> = {
  OK: 'stream: OK\0',
  FOUND: 'stream: Eicar-Test-Signature FOUND\0',
  GARBAGE: 'stream: size limit exceeded ERROR\0',
};
let clamMode: ClamMode = 'OK';
let scans = 0;
let clamServer: Server;
const sockets = new Set<Socket>();

const startFakeClamd = (): Promise<Server> =>
  new Promise((resolve) => {
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      let received = Buffer.alloc(0);
      socket.on('data', (data: Buffer) => {
        received = Buffer.concat([received, data]);
        if (received.subarray(-4).equals(Buffer.alloc(4, 0))) {
          scans += 1;
          socket.end(CLAM_REPLIES[clamMode]);
        }
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });

// Nothing listens on port 1, and no system hands it out. A port that was open and closed again is given to the next
// server that asks, which can be the fake clamd of a test file running beside this one.
const CLOSED_PORT = 1;

// ---- the app ----------------------------------------------------------------------------------------------

const spies = {
  filesCreate: vi.fn(),
  artifactCreate: vi.fn(),
  withBufferWorkspace: vi.fn(),
  probe: vi.fn(),
  runCandidates: vi.fn(),
  findCapableModels: vi.fn(),
  rabbitPublish: vi.fn(),
};

let app: NestExpressApplication;
let baseUrl = '';

beforeAll(async () => {
  state.storagePath = mkdtempSync(join(tmpdir(), 'claw-scan-all-'));
  clamServer = await startFakeClamd();
  state.clamPort = (clamServer.address() as AddressInfo).port;

  const security = new FileSecurityManager(new ClamavClient());
  const filesService = new FilesService(
    { create: spies.filesCreate } as never,
    {} as never,
    { publish: spies.rabbitPublish } as never,
    security,
    new ChunkedUploadManager(createDefaultSettingsReader(), new FileMediaMetricsService()),
    { processFile: vi.fn().mockResolvedValue(undefined) } as never,
    {} as never,
  );
  const media = { withBufferWorkspace: spies.withBufferWorkspace, probe: spies.probe };
  const capability = { findCapableModels: spies.findCapableModels };
  const transcription = { runCandidates: spies.runCandidates };
  const costs = {};
  const metrics = {};
  const readService = new TranscriptionReadService(
    new TranscriptionReadManager(
      capability as never,
      transcription as never,
      media as never,
      {} as never,
      metrics as never,
      security,
      createDefaultSettingsReader(),
      { refusalFor: vi.fn().mockResolvedValue(null) } as never,
    ),
  );
  const chunkService = new TranscriptionChunkService(
    new TranscriptionChunkManager(
      capability as never,
      transcription as never,
      costs as never,
      metrics as never,
      security,
    ),
  );
  const mediaService = new TranscriptionMediaService(
    new TranscriptionMediaManager(
      capability as never,
      transcription as never,
      media as never,
      costs as never,
      metrics as never,
      security,
      createDefaultSettingsReader(),
    ),
  );
  const artifactsService = new ArtifactsService(
    { create: spies.artifactCreate } as never,
    security,
  );

  const moduleRef = await Test.createTestingModule({
    controllers: [
      FilesController,
      FilesInternalController,
      FilesMediaInternalController,
      ArtifactsController,
    ],
    providers: [
      { provide: FilesService, useValue: filesService },
      { provide: VideoCancellationService, useValue: {} },
      { provide: TranscriptionReadService, useValue: readService },
      { provide: TranscriptionChunkService, useValue: chunkService },
      { provide: TranscriptionMediaService, useValue: mediaService },
      { provide: FileChunksRepository, useValue: {} },
      { provide: FilesRepository, useValue: {} },
      { provide: VideoFramesService, useValue: {} },
      { provide: ArtifactsService, useValue: artifactsService },
      { provide: PublishedArtifactsRepository, useValue: {} },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  // The same limit as main.ts: a 15 MB file is a JSON body of about 21 MB.
  app.useBodyParser('json', { limit: '75mb' });
  app.use((request: { user?: unknown }, _response: unknown, next: () => void) => {
    request.user = { id: 'user-1' };
    next();
  });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new GlobalExceptionFilter());
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${String(((app.getHttpServer() as Server).address() as AddressInfo).port)}/api/v1`;
});

afterAll(async () => {
  await app.close();
  for (const socket of sockets) {
    socket.destroy();
  }
  await new Promise<void>((resolve) => clamServer.close(() => resolve()));
  rmSync(state.storagePath, { recursive: true, force: true });
});

beforeEach(() => {
  clamMode = 'OK';
  scans = 0;
  state.clamPort = (clamServer.address() as AddressInfo).port;
  vi.clearAllMocks();
  vi.mocked(extractTextFromPdf).mockResolvedValue({
    text: 'page',
    isScanned: false,
    pages: [{ number: 1, text: 'page' }],
    totalPages: 1,
  });
  vi.mocked(extractTextFromDocument).mockResolvedValue('doc text');
  vi.mocked(probeAudioSeconds).mockResolvedValue(3);
  spies.withBufferWorkspace.mockImplementation(
    async (_bytes: Buffer, task: (w: object) => unknown) => task({}),
  );
  spies.probe.mockResolvedValue({ ok: false });
  spies.findCapableModels.mockResolvedValue([]);
  spies.runCandidates.mockResolvedValue(null);
  spies.filesCreate.mockResolvedValue({ id: 'file-1', filename: 'a.txt' });
  spies.artifactCreate.mockResolvedValue({
    id: 'art_1',
    publicId: 'p'.repeat(32),
    title: null,
    filename: 'a.txt',
    mimeType: 'text/plain',
    sizeBytes: 5,
    sha256: 'x',
    createdAt: new Date('2026-12-03T00:00:00Z'),
  });
});

// ---- the paths --------------------------------------------------------------------------------------------

const b64 = (bytes: Buffer | string): string => Buffer.from(bytes).toString('base64');
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
// A real, minimal .docx: the package check (G8) refuses a ZIP it cannot read, so a junk fixture would stop at it.
const DOCX = await new JSZip()
  .file('[Content_Types].xml', '<Types/>')
  .file('word/document.xml', '<w:document/>')
  .generateAsync({ type: 'nodebuffer' });
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(40, 1)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32),
]);
const WAV = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WAVE'),
  Buffer.alloc(40),
]);
const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

type Hit = { status: number; body: Record<string, unknown> };
type ScannedPath = {
  name: string;
  /** What a scan refusal looks like on THIS route. */
  refused: { found: (hit: Hit) => void; down: (hit: Hit) => void };
  call: () => Promise<Hit>;
  /** Everything that must stay untouched when the scan refuses, and be reached when it passes. */
  downstream: () => number;
};

const post = async (
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Hit> => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};
const service = { Authorization: `Service ${TOKEN}` };

// `reasonCodes` is the stable machine field (never a signature name, name or content): a client reads it
// instead of the English message.
const rejected422 = (hit: Hit): void => {
  expect(hit.status).toBe(422);
  expect(hit.body['code']).toBe('FILE_SECURITY_CHECK_FAILED');
  expect(hit.body['reasonCodes']).toEqual(['antivirus_scan']);
  expect(JSON.stringify(hit.body['reasonCodes'])).not.toContain('Eicar');
};
const unavailable503 = (hit: Hit): void => {
  expect(hit.status).toBe(503);
  expect(hit.body['code']).toBe('ANTIVIRUS_UNAVAILABLE');
  expect(hit.body['reasonCodes']).toEqual(['antivirus_unavailable']);
};

const PATHS: ScannedPath[] = [
  {
    name: 'POST /files/extract-text (PDF)',
    call: () => post('/files/extract-text', { filename: 'a.pdf', contentBase64: b64(PDF) }),
    downstream: () => vi.mocked(extractTextFromPdf).mock.calls.length,
    refused: { found: rejected422, down: unavailable503 },
  },
  {
    name: 'POST /files/extract-text (DOCX)',
    call: () => post('/files/extract-text', { filename: 'a.docx', contentBase64: b64(DOCX) }),
    downstream: () => vi.mocked(extractTextFromDocument).mock.calls.length,
    refused: { found: rejected422, down: unavailable503 },
  },
  {
    name: 'POST /files/transcribe-text',
    call: () =>
      post('/files/transcribe-text', {
        fileName: 'clip.mp3',
        mimeType: 'audio/mpeg',
        contentBase64: b64(MP3),
      }),
    downstream: () => spies.withBufferWorkspace.mock.calls.length,
    refused: { found: rejected422, down: unavailable503 },
  },
  {
    name: 'POST /internal/files/transcribe-media',
    call: () =>
      post(
        '/internal/files/transcribe-media',
        {
          requestId: 'job-1',
          fileName: 'talk.mp3',
          mimeType: 'audio/mpeg',
          contentBase64: b64(MP3),
          maxSeconds: 600,
          maxCostMicroUsd: 1000,
        },
        service,
      ),
    downstream: () => spies.withBufferWorkspace.mock.calls.length,
    // A refused recording is a 200 REFUSED answer with nothing spent (the route's own contract).
    refused: {
      found: (hit) => {
        expect(hit.status).toBe(200);
        expect(hit.body).toMatchObject({ outcome: 'REFUSED', reason: 'REJECTED', costMicroUsd: 0 });
      },
      down: (hit) => {
        expect(hit.status).toBe(200);
        expect(hit.body).toMatchObject({
          outcome: 'REFUSED',
          reason: 'SCANNER_UNAVAILABLE',
          costMicroUsd: 0,
        });
      },
    },
  },
  {
    name: 'POST /internal/files/transcribe-chunk',
    call: () =>
      post(
        '/internal/files/transcribe-chunk',
        { requestId: 'live:1:0', mimeType: 'audio/wav', contentBase64: b64(WAV) },
        service,
      ),
    downstream: () => vi.mocked(probeAudioSeconds).mock.calls.length,
    refused: { found: rejected422, down: unavailable503 },
  },
  {
    name: 'POST /artifacts',
    call: () =>
      post('/artifacts', {
        filename: 'notes.txt',
        mimeType: 'text/plain',
        content: 'hello',
        sha256: sha('hello'),
      }),
    downstream: () => spies.artifactCreate.mock.calls.length,
    refused: { found: rejected422, down: unavailable503 },
  },
  {
    name: 'POST /internal/files/scan',
    call: () =>
      post(
        '/internal/files/scan',
        { filename: 'notes.txt', mimeType: 'text/plain', contentBase64: b64('hello') },
        service,
      ),
    downstream: () => 0,
    refused: { found: rejected422, down: unavailable503 },
  },
  {
    name: 'POST /internal/files/upload-internal (already scanned)',
    call: () =>
      post(
        '/internal/files/upload-internal',
        { filename: 'notes.txt', mimeType: 'text/plain', contentBase64: b64('hello') },
        service,
      ),
    downstream: () => spies.filesCreate.mock.calls.length,
    refused: { found: rejected422, down: unavailable503 },
  },
  {
    name: 'POST /files/upload (image mask, hidden from the library)',
    call: () =>
      post('/files/upload', {
        filename: 'mask-photo.png',
        mimeType: 'image/png',
        sizeBytes: PNG.length,
        content: b64(PNG),
        purpose: 'IMAGE_MASK',
      }),
    downstream: () => spies.filesCreate.mock.calls.length,
    refused: { found: rejected422, down: unavailable503 },
  },
  {
    name: 'POST /internal/files/store-image (already scanned)',
    call: () =>
      post(
        '/internal/files/store-image',
        { userId: 'user-1', filename: 'a.txt', mimeType: 'text/plain', base64Data: b64('hello') },
        service,
      ),
    downstream: () => spies.filesCreate.mock.calls.length,
    refused: { found: rejected422, down: unavailable503 },
  },
];

describe('every route that takes bytes scans them first', () => {
  describe.each(PATHS)('$name', (path) => {
    it('refuses a ClamAV FOUND reply and reaches no parser, ffmpeg, provider or storage', async () => {
      clamMode = 'FOUND';
      const hit = await path.call();
      path.refused.found(hit);
      expect(scans).toBe(1);
      expect(path.downstream()).toBe(0);
      expect(spies.filesCreate).not.toHaveBeenCalled();
      expect(spies.runCandidates).not.toHaveBeenCalled();
    });

    it('refuses when the scanner is down (fail closed) and reaches nothing after it', async () => {
      state.clamPort = CLOSED_PORT;
      const hit = await path.call();
      path.refused.down(hit);
      expect(scans).toBe(0);
      expect(path.downstream()).toBe(0);
      expect(spies.filesCreate).not.toHaveBeenCalled();
      expect(spies.runCandidates).not.toHaveBeenCalled();
    });

    it('control: a clean reply scans once and lets the route do its work', async () => {
      const hit = await path.call();
      expect(scans).toBe(1);
      expect(hit.body['code']).not.toBe('FILE_SECURITY_CHECK_FAILED');
      expect(hit.body['code']).not.toBe('ANTIVIRUS_UNAVAILABLE');
      expect(hit.body['reason']).not.toBe('REJECTED');
      expect(hit.body['reason']).not.toBe('SCANNER_UNAVAILABLE');
      if (path.name !== 'POST /internal/files/scan') {
        expect(path.downstream()).toBeGreaterThan(0);
      }
    });
  });
});

describe('POST /files/upload with a purpose', () => {
  it('stores a scanned mask as IMAGE_MASK', async () => {
    const hit = await post('/files/upload', {
      filename: 'mask-photo.png',
      mimeType: 'image/png',
      sizeBytes: PNG.length,
      content: b64(PNG),
      purpose: 'IMAGE_MASK',
    });

    expect(hit.status).toBe(201);
    expect(scans).toBe(1);
    expect(spies.filesCreate).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', purpose: 'IMAGE_MASK' }),
    );
  });
});

describe('POST /internal/files/scan', () => {
  const scan = (body: unknown, headers: Record<string, string> = service): Promise<Hit> =>
    post('/internal/files/scan', body, headers);
  const ok = { filename: 'notes.txt', mimeType: 'text/plain', contentBase64: b64('hello') };

  it('answers 200 { clean: true } and stores nothing', async () => {
    const storedBefore = readdirSync(state.storagePath).sort();
    const hit = await scan(ok);
    expect(hit).toEqual({ status: 200, body: { clean: true } });
    expect(spies.filesCreate).not.toHaveBeenCalled();
    expect(spies.rabbitPublish).not.toHaveBeenCalled();
    expect(readdirSync(state.storagePath).sort()).toEqual(storedBefore);
  });

  it('never logs the file name, whether it passes, is refused or the scanner is down', async () => {
    const lines: string[] = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((message: unknown) => {
        lines.push(String(message));
      });
    }
    const named = { ...ok, filename: 'jane-doe-passport.exe' };
    await scan({ ...ok, filename: 'jane-doe-passport.txt' });
    await scan(named);
    clamMode = 'FOUND';
    await scan({ ...ok, filename: 'jane-doe-passport.txt' });
    state.clamPort = CLOSED_PORT;
    await scan({ ...ok, filename: 'jane-doe-passport.txt' });
    vi.restoreAllMocks();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join(' | ')).not.toContain('jane-doe');
  });

  it('takes the biggest file the contract allows (15 MB decoded, a ~20 MB body)', async () => {
    const hit = await scan({
      filename: 'big.bin',
      mimeType: 'application/octet-stream',
      // '/' decodes to 0xFF bytes: zero bytes would look like clamd's end-of-stream marker to the fake.
      contentBase64: '/'.repeat(SCAN_ONLY_MAX_BASE64_LENGTH),
    });
    expect(hit).toEqual({ status: 200, body: { clean: true } });
    expect(scans).toBe(1);
  });

  it('refuses a bigger one with a clear 413 and nothing decoded or scanned (a ~22 MB body)', async () => {
    const hit = await scan({
      filename: 'big.bin',
      mimeType: 'application/octet-stream',
      contentBase64: 'A'.repeat(22_000_000),
    });
    expect(hit.status).toBe(413);
    expect(hit.body['code']).toBe('SCAN_PAYLOAD_TOO_LARGE');
    expect(String(hit.body['message'])).toContain('15000000');
    expect(scans).toBe(0);
  });

  it('needs the service token', async () => {
    expect((await scan(ok, {})).status).toBe(401);
    expect((await scan(ok, { Authorization: 'Service nope' })).status).toBe(401);
    expect(scans).toBe(0);
  });

  it('refuses a body that breaks the contract before scanning it', async () => {
    expect((await scan({ ...ok, filename: 'x'.repeat(256) })).status).toBe(400);
    expect((await scan({ ...ok, contentBase64: '' })).status).toBe(400);
    expect((await scan({ ...ok, mimeType: undefined })).status).toBe(400);
    expect((await scan({ ...ok, extra: 1 })).status).toBe(400);
    expect(scans).toBe(0);
  });

  it('gives a scanner reply that is neither OK nor FOUND its own code, not the infected one', async () => {
    clamMode = 'GARBAGE';
    const hit = await scan(ok);
    expect(hit.status).toBe(422);
    expect(hit.body['code']).toBe('FILE_SECURITY_CHECK_FAILED');
    expect(hit.body['reasonCodes']).toEqual(['antivirus_unexpected_response']);
    // The English message is unchanged; the reply text never reaches the machine field.
    expect(String(hit.body['message'])).toContain('antivirus_scan: unexpected_response');
    expect(JSON.stringify(hit.body['reasonCodes'])).not.toContain('size limit');
  });

  it('refuses a file the content checks reject (dangerous name) with the upload mapping', async () => {
    const hit = await scan({ ...ok, filename: 'setup.exe' });
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(['filename_validation', 'dangerous_extension']);
    expect(String(hit.body['message'])).toContain('dangerous_extension');
    expect(JSON.stringify(hit.body)).not.toContain('setup.exe');
  });

  it('refuses bytes that are not what the declared type says', async () => {
    const hit = await scan({
      filename: 'a.pdf',
      mimeType: 'application/pdf',
      contentBase64: b64('hello'),
    });
    expect(hit.status).toBe(422);
    expect(hit.body['reasonCodes']).toEqual(['magic_bytes', 'mime_magic_mismatch']);
    expect(String(hit.body['message'])).toContain('mime_magic_mismatch');
  });
});

describe('chunked upload staging never holds more than the declared size', () => {
  const upload = (path: string, body: unknown): Promise<Hit> => post(`/files${path}`, body);
  const init = (sizeBytes: number, totalChunks: number): Promise<Hit> =>
    upload('/upload/chunked/init', {
      filename: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes,
      totalChunks,
    });

  it('refuses a chunk that takes the staged bytes over the declared size, and keeps nothing of it', async () => {
    const session = (await init(10, 2)).body['uploadId'] as string;
    const first = await upload(`/upload/chunked/${session}/chunks/0`, { content: b64('123456') });
    expect(first.status).toBe(201);
    const second = await upload(`/upload/chunked/${session}/chunks/1`, { content: b64('7890123') });
    expect(second.status).toBe(413);
    expect(second.body['code']).toBe('CHUNKED_UPLOAD_EXCEEDS_DECLARED_SIZE');
    const staged = readdirSync(join(state.storagePath, '.chunk-sessions', session));
    expect(staged).not.toContain('chunk-1.bin');
  });

  it('refuses a single chunk larger than the whole declared file', async () => {
    const session = (await init(4, 1)).body['uploadId'] as string;
    const hit = await upload(`/upload/chunked/${session}/chunks/0`, { content: b64('12345') });
    expect(hit.status).toBe(413);
  });

  it('lets a chunk be re-sent without counting it twice', async () => {
    const session = (await init(10, 2)).body['uploadId'] as string;
    await upload(`/upload/chunked/${session}/chunks/0`, { content: b64('123456') });
    const again = await upload(`/upload/chunked/${session}/chunks/0`, { content: b64('123456') });
    expect(again.status).toBe(201);
  });

  it('caps the open sessions one user can hold', async () => {
    let refused: Hit | undefined;
    for (let opened = 0; opened < 40 && refused === undefined; opened += 1) {
      const hit = await init(10, 1);
      if (hit.status !== 201) {
        refused = hit;
      }
    }
    expect(refused?.status).toBe(429);
    expect(refused?.body['code']).toBe('CHUNKED_UPLOAD_TOO_MANY_SESSIONS');
  });
});
