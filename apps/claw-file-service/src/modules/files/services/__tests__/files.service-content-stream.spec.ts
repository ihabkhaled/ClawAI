// 2026-11-30: six internal content reads of 45 MB files took file-service to 2,091 MiB. The route
// now waits for a read budget, keeps it until the answer is gone, and encodes the bytes from disk.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { type Response } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { FileIngestionStatus } from '../../../../generated/prisma';
import { EntityNotFoundException } from '../../../../common/errors';
import { FilesService } from '../files.service';

const { storage } = vi.hoisted(() => ({ storage: { root: '' } }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn(() => ({ FILE_STORAGE_PATH: storage.root })) },
}));

const MIB = 1024 * 1024;
const BYTES = Buffer.from(Array.from({ length: 70_001 }, (_, i) => (i * 13) % 256));

type Reader = PassThrough & {
  headers: Record<string, string>;
  setHeader: (name: string, value: string) => void;
  status: (code: number) => Reader;
  json: (body: object) => Reader;
  /** Reads the whole answer and returns it parsed. */
  readAll: () => Promise<Record<string, unknown>>;
};

const reader = (): Reader => {
  const stream = new PassThrough({ highWaterMark: 1024 }) as Reader;
  stream.headers = {};
  stream.setHeader = (name, value) => {
    stream.headers[name] = value;
  };
  stream.status = () => stream;
  stream.json = (body) => {
    stream.end(JSON.stringify(body));
    return stream;
  };
  stream.readAll = async () => {
    const pieces: Buffer[] = [];
    for await (const piece of stream) {
      pieces.push(piece as Buffer);
    }
    return JSON.parse(Buffer.concat(pieces).toString('utf8')) as Record<string, unknown>;
  };
  return stream;
};

describe('FilesService.sendFileContent', () => {
  let storagePath: string;
  let files: Record<'findById' | 'findRowById' | 'findStoredContent' | 'hasStoredContent', Mock>;
  let service: FilesService;
  let row: Record<string, unknown>;

  beforeAll(() => {
    storage.root = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-content-'));
    storagePath = path.join(storage.root, 'stored.bin');
    fs.writeFileSync(storagePath, BYTES);
  });

  afterAll(() => {
    fs.rmSync(storage.root, { recursive: true, force: true });
  });

  beforeEach(() => {
    row = {
      id: 'file-1',
      userId: 'owner-1',
      filename: 'report.bin',
      mimeType: 'text/plain',
      sizeBytes: 45 * MIB,
      storagePath,
      extractedText: 'the text',
      extractionError: null,
      extractionMetadata: null,
      ingestionStatus: FileIngestionStatus.COMPLETED,
    };
    files = {
      findById: vi.fn(async () => row),
      findRowById: vi.fn(async () => row),
      findStoredContent: vi.fn(async () => BYTES.toString('base64')),
      hasStoredContent: vi.fn(async () => true),
    };
    service = new FilesService(
      files as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        processFile: vi.fn(),
        requestVideoProcessing: vi.fn(),
        updateIngestionStatus: vi.fn(),
      },
      {} as never,
    );
  });

  const send = (res: Reader, includeContent = true, userId = 'owner-1') =>
    service.sendFileContent('file-1', userId, { includeContent }, res as unknown as Response);

  const answer = async (includeContent = true): Promise<Record<string, unknown>> => {
    const res = reader();
    const taken = res.readAll();
    await send(res, includeContent);
    return taken;
  };

  it('answers with the stored bytes without ever loading the content column', async () => {
    await expect(answer()).resolves.toEqual({
      id: 'file-1',
      filename: 'report.bin',
      mimeType: 'text/plain',
      content: BYTES.toString('base64'),
      extractedText: 'the text',
      ingestionStatus: FileIngestionStatus.COMPLETED,
      extractionError: null,
    });
    expect(files.findStoredContent).not.toHaveBeenCalled();
  });

  it('leaves the bytes out when asked, and does not look for them', async () => {
    await expect(answer(false)).resolves.toMatchObject({
      content: null,
      extractedText: 'the text',
    });
    expect(files.hasStoredContent).not.toHaveBeenCalled();
  });

  it('answers a generated video, stored as a file only, from the stored file', async () => {
    files.hasStoredContent.mockResolvedValue(false);
    row['mimeType'] = 'video/mp4';

    await expect(answer()).resolves.toMatchObject({
      mimeType: 'video/mp4',
      content: BYTES.toString('base64'),
    });
    expect(files.findStoredContent).not.toHaveBeenCalled();
  });

  it('keeps content null for a row that stores none, as for a file inside an archive', async () => {
    files.hasStoredContent.mockResolvedValue(false);

    await expect(answer()).resolves.toMatchObject({ content: null });
    expect(files.findStoredContent).not.toHaveBeenCalled();
  });

  it('falls back to the stored column when the copy on disk is gone', async () => {
    row = { ...row, storagePath: path.join(storage.root, 'missing.bin') };

    await expect(answer()).resolves.toMatchObject({ content: BYTES.toString('base64') });
    expect(files.findStoredContent).toHaveBeenCalledWith('file-1');
  });

  it('does not read the next large file until the reader has the first one', async () => {
    const slow = reader();
    const first = send(slow);
    const next = reader();
    const nextTaken = next.readAll();
    const second = send(next);

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(files.findRowById).toHaveBeenCalledTimes(1);

    await slow.readAll();
    await Promise.all([first, second, nextTaken]);
    expect(files.findRowById).toHaveBeenCalledTimes(2);
  });

  it('gives its place back when a reader leaves', async () => {
    const leaving = reader();
    const first = send(leaving);
    setTimeout(() => leaving.destroy(), 20);
    await first;

    await expect(answer()).resolves.toMatchObject({ id: 'file-1' });
  });

  it("refuses another user's id before anything waits or any text is read", async () => {
    const holding = reader();
    const first = send(holding);
    await new Promise((resolve) => setTimeout(resolve, 20));
    files.findRowById.mockClear();

    await expect(send(reader(), true, 'intruder')).rejects.toBeInstanceOf(EntityNotFoundException);

    expect(files.findRowById).not.toHaveBeenCalled();
    await holding.readAll();
    await first;
  });
});
