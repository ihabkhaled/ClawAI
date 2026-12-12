// Production 2026-12-03: a disallowed type was refused by the DTO with a bare "Validation failed", so the
// client had no code to translate. The type check belongs to FilesService, which answers INVALID_MIME_TYPE.
// These drive the real routes (controller, pipes, exception filter, service, chunked session manager) and
// prove that BOTH upload paths still refuse the type and keep nothing.

import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GlobalExceptionFilter } from '../../../app/filters/global-exception.filter';
import { FilesController } from '../controllers/files.controller';
import { ChunkedUploadManager } from '../managers/chunked-upload.manager';
import { createDefaultSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { FilesService } from '../services/files.service';
import { TranscriptionReadService } from '../services/transcription-read.service';
import { VideoCancellationService } from '../services/video-cancellation.service';

const state = vi.hoisted(() => ({ storagePath: '' }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ FILE_RETENTION_DAYS: 0, FILE_STORAGE_PATH: state.storagePath }) },
}));

const spies = { create: vi.fn(), scan: vi.fn(), publish: vi.fn(), process: vi.fn() };

let app: NestExpressApplication;
let baseUrl = '';

beforeAll(async () => {
  state.storagePath = mkdtempSync(join(tmpdir(), 'claw-bad-type-'));
  const filesService = new FilesService(
    { create: spies.create } as never,
    {} as never,
    { publish: spies.publish } as never,
    { runAllChecks: spies.scan } as never,
    new ChunkedUploadManager(createDefaultSettingsReader(), new FileMediaMetricsService()),
    { processFile: spies.process } as never,
    {} as never,
  );
  const moduleRef = await Test.createTestingModule({
    controllers: [FilesController],
    providers: [
      { provide: FilesService, useValue: filesService },
      { provide: VideoCancellationService, useValue: {} },
      { provide: TranscriptionReadService, useValue: {} },
    ],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>();
  app.use((request: { user?: unknown }, _response: unknown, next: () => void) => {
    request.user = { id: 'user-1' };
    next();
  });
  app.useGlobalFilters(new GlobalExceptionFilter());
  await app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${String(((app.getHttpServer() as Server).address() as AddressInfo).port)}`;
});

afterAll(async () => {
  await app.close();
  rmSync(state.storagePath, { recursive: true, force: true });
});

beforeEach(() => {
  vi.clearAllMocks();
});

const post = async (
  path: string,
  body: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> => {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

const storedEntries = (): string[] =>
  readdirSync(state.storagePath, { recursive: true }).map(String);

describe.each(['application/x-msdownload', 'application/vnd.microsoft.portable-executable'])(
  'a %s upload',
  (mimeType) => {
    const content = Buffer.from('MZ not really a program').toString('base64');
    const sizeBytes = Buffer.from(content, 'base64').length;

    it('is refused by POST /files/upload with INVALID_MIME_TYPE and nothing is kept', async () => {
      const hit = await post('/files/upload', {
        filename: 'tool.exe',
        mimeType,
        sizeBytes,
        content,
      });

      expect(hit.status).toBe(400);
      expect(hit.body['code']).toBe('INVALID_MIME_TYPE');
      expect(spies.scan).not.toHaveBeenCalled();
      expect(spies.create).not.toHaveBeenCalled();
      expect(spies.publish).not.toHaveBeenCalled();
      expect(storedEntries()).toEqual([]);
    });

    it('is refused by POST /files/upload/chunked/init with INVALID_MIME_TYPE and no session', async () => {
      const hit = await post('/files/upload/chunked/init', {
        filename: 'tool.exe',
        mimeType,
        sizeBytes,
        totalChunks: 1,
      });

      expect(hit.status).toBe(400);
      expect(hit.body['code']).toBe('INVALID_MIME_TYPE');
      expect(hit.body['uploadId']).toBeUndefined();
      expect(spies.create).not.toHaveBeenCalled();
      expect(storedEntries()).toEqual([]);
    });
  },
);

// The DTO no longer bounds the type to the allowlist, so a refused value is any text up to 100
// characters, newlines included: it must not reach a log line.
describe('a MIME type carrying a forged log line', () => {
  it('is refused without being written to the log', async () => {
    const written: string[] = [];
    const capture = (message: unknown): void => {
      written.push(String(message));
    };
    const levels = (['log', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(Logger.prototype, level).mockImplementation(capture),
    );

    const hit = await post('/files/upload', {
      filename: 'tool.exe',
      mimeType: 'text/x\nFORGED-LOG-LINE',
      sizeBytes: 1,
      content: 'YQ==',
    });
    for (const spy of levels) {
      spy.mockRestore();
    }

    expect(hit.body['code']).toBe('INVALID_MIME_TYPE');
    expect(written.join('|')).not.toContain('FORGED-LOG-LINE');
  });
});
