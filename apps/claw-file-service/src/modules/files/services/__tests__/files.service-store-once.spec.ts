// file-generation sends a finished file again when it did not hear the answer. The same key must give the
// same file: no second copy, and no bytes on the disk that no row points to.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { vi } from 'vitest';

import { Prisma } from '../../../../generated/prisma';
import { FilesService } from '../files.service';

const { dirs } = vi.hoisted(() => ({ dirs: { storage: '' } }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ FILE_STORAGE_PATH: dirs.storage, FILE_RETENTION_DAYS: 0 }) },
}));

const BODY = {
  userId: 'user-1',
  filename: 'cats.txt',
  mimeType: 'text/plain',
  base64Data: Buffer.from('all about cats').toString('base64'),
  idempotencyKey: 'filegen:g1:1',
};

describe('FilesService.storeImage with an idempotency key', () => {
  let rows: Map<string, Record<string, unknown>>;
  let scan: ReturnType<typeof vi.fn>;
  let service: FilesService;

  beforeEach(() => {
    dirs.storage = fs.mkdtempSync(path.join(os.tmpdir(), 'store-once-'));
    rows = new Map();
    scan = vi.fn().mockResolvedValue({ passed: true, checks: [] });
    const repository = {
      findById: vi.fn(async (id: string) => rows.get(id) ?? null),
      findRowById: vi.fn(async (id: string) => rows.get(id) ?? null),
      // The primary key, as PostgreSQL holds it.
      create: vi.fn(async (data: Record<string, unknown>) => {
        const id = (data['id'] as string | undefined) ?? `cuid-${String(rows.size)}`;
        if (rows.has(id)) {
          throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: 'test',
          });
        }
        rows.set(id, { ...data, id });
        return { ...data, id };
      }),
    };
    service = new FilesService(
      repository as never,
      {} as never,
      { publish: vi.fn() } as never,
      { runAllChecks: scan, getSanitizedFilename: (name: string) => name } as never,
      {} as never,
      {} as never,
      {} as never,
    );
  });

  afterEach(() => {
    fs.rmSync(dirs.storage, { recursive: true, force: true });
  });

  const onDisk = () => fs.readdirSync(dirs.storage);

  it('answers a repeated store with the file of the first one', async () => {
    const first = await service.storeImage(BODY);
    const again = await service.storeImage(BODY);

    expect(again).toEqual(first);
    expect(rows.size).toBe(1);
    expect(onDisk()).toHaveLength(1);
    expect(scan).toHaveBeenCalledTimes(1);
  });

  it('keeps one copy when the repeat arrives while the first is still being scanned', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    scan.mockReturnValueOnce(held.then(() => ({ passed: true, checks: [] })));
    const first = service.storeImage(BODY);
    await vi.waitFor(() => {
      expect(scan).toHaveBeenCalledTimes(1);
    });
    const again = await service.storeImage(BODY);
    release();

    expect(await first).toEqual(again);
    expect(rows.size).toBe(1);
    expect(onDisk()).toHaveLength(1);
    expect([...rows.values()][0]?.['storagePath']).toBe(path.join(dirs.storage, onDisk()[0] ?? ''));
  });

  it.each([
    ['another key', { idempotencyKey: 'filegen:g1:2' }],
    ['another owner', { userId: 'user-2' }],
    ['other bytes', { base64Data: Buffer.from('all about dogs').toString('base64') }],
  ])('makes a file of its own for %s', async (_name, change) => {
    const first = await service.storeImage(BODY);
    const other = await service.storeImage({ ...BODY, ...change });

    expect(other.fileId).not.toBe(first.fileId);
    expect(rows.size).toBe(2);
  });

  it('stores every call of its own without a key, as before', async () => {
    const { idempotencyKey: _key, ...body } = BODY;
    await service.storeImage(body);
    await service.storeImage(body);

    expect(rows.size).toBe(2);
  });
});
