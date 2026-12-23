import { CachedSettingsReader, defineRegistry, type StoredSettingRow } from '@claw/shared-settings';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntityNotFoundException } from '../../../common/errors';
import { type RedisService } from '../../../infrastructure/redis/redis.service';
import { type FilesService } from '../../files/services/files.service';
import { FILE_MANAGE_TRANSLATIONS } from '../constants/file-manage-translations';
import {
  fileManageDeleteConfirmSchema,
  fileManageDeletePreviewSchema,
  fileManageSearchSchema,
} from '../dto/file-manage.dto';
import { FileManageDeleteStatus, FileManageResultStatus } from '../enums/file-manage-status.enum';
import { type FileManageRepository } from '../repositories/file-manage.repository';
import { PendingFileDeleteRepository } from '../repositories/pending-file-delete.repository';
import { FileManageService } from '../services/file-manage.service';
import { fileManageSettings } from '../settings/file-manage.settings';
import { type FileManageCriteria, type FileManageRow } from '../types/file-manage.types';

type Stored = FileManageRow & { userId: string; parentFileId?: string };

const file = (id: string, filename: string, userId = 'u1', parentFileId?: string): Stored => ({
  id,
  filename,
  userId,
  parentFileId,
  mimeType: 'application/pdf',
  sizeBytes: 10,
  createdAt: new Date(0),
});

let files: Stored[];
let stored: StoredSettingRow[];
const redisStore = new Map<string, string>();
const deleteFile = vi.fn();

const redis = {
  set: async (key: string, value: string) => void redisStore.set(key, value),
  get: async (key: string) => redisStore.get(key) ?? null,
  deleteIfValue: async (key: string, expected: string) =>
    redisStore.get(key) === expected && redisStore.delete(key),
} as unknown as RedisService;

/** The database filter reads `_` and `%` as wildcards here, so the literal re-check is exercised. */
function likeMatches(filename: string, query: string): boolean {
  const name = filename.toLowerCase();
  const wanted = query.toLowerCase();
  return Array.from({ length: name.length }, (_, start) => name.slice(start)).some((tail) =>
    [...wanted].every((char, at) => char === '_' || char === '%' || tail[at] === char),
  );
}

const repository = {
  search: async ({ userId, query }: FileManageCriteria, take: number) =>
    files
      .filter((f) => f.userId === userId && f.parentFileId === undefined)
      .filter((f) => query === undefined || likeMatches(f.filename, query))
      .slice(0, take),
  findOwned: async (userId: string, ids: string[]) =>
    files.filter((f) => f.userId === userId && ids.includes(f.id)),
  findChildIds: async (userId: string, parents: string[]) =>
    files
      .filter((f) => f.userId === userId && parents.includes(f.parentFileId ?? ''))
      .map((f) => f.id),
} as unknown as FileManageRepository;

async function build(): Promise<FileManageService> {
  const reader = new CachedSettingsReader({
    load: async () => stored,
    registries: [defineRegistry('file', fileManageSettings)],
    clock: { now: () => Date.now() },
    logger: { warn: vi.fn(), error: vi.fn() },
    metrics: { increment: vi.fn(), gauge: vi.fn() },
  });
  await reader.refresh();
  return new FileManageService(
    repository,
    new PendingFileDeleteRepository(redis),
    { deleteFile } as unknown as FilesService,
    reader,
  );
}

const setting = (key: string, value: string): StoredSettingRow => ({
  key,
  value,
  version: 1,
  updatedAt: new Date(0),
  updatedBy: null,
  defaultHash: null,
});

async function confirmable(service: FileManageService, fileIds: string[]): Promise<string> {
  const preview = await service.preview({ userId: 'u1', fileIds });
  if (preview.status !== FileManageDeleteStatus.NEEDS_CONFIRM) {
    throw new Error(preview.status);
  }
  return preview.confirmationToken;
}

beforeEach(() => {
  files = [
    file('a', 'report.pdf'),
    file('b', 'report-old.pdf'),
    file('c', 'تقرير المبيعات.pdf'),
    file('d', 'my_notes.txt'),
    file('e', 'myXnotes.txt'),
    file('z', 'secret.pdf', 'u2'),
    file('z1', 'inner.txt', 'u1', 'a'),
    file('z2', 'deeper.txt', 'u1', 'z1'),
  ];
  stored = [];
  redisStore.clear();
  deleteFile.mockReset();
  deleteFile.mockResolvedValue(undefined);
});

describe('search', () => {
  it("lists only the owner's matching files, in any language, literally", async () => {
    const service = await build();
    const arabic = await service.search({ userId: 'u1', query: 'تقرير' });
    expect(arabic.items.map((i) => i.fileId)).toEqual(['c']);
    const underscore = await service.search({ userId: 'u1', query: 'my_n' });
    expect(underscore.items.map((i) => i.fileId)).toEqual(['d']);
    expect((await service.search({ userId: 'u1', query: 'secret' })).items).toEqual([]);
  });

  it('says when more match than are listed', async () => {
    stored = [setting('file.manage.searchMaxResults', '1')];
    const result = await (await build()).search({ userId: 'u1' });
    expect(result.items).toHaveLength(1);
    expect(result.hasMore).toBe(true);
  });

  it('refuses when switched off', async () => {
    stored = [setting('file.manage.enabled', 'false')];
    await expect((await build()).search({ userId: 'u1' })).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
    });
  });
});

describe('delete preview', () => {
  it('lists what goes, with extracted files, and deletes nothing', async () => {
    const preview = await (await build()).preview({ userId: 'u1', query: 'REPORT.PDF' });
    expect(preview).toMatchObject({
      status: FileManageDeleteStatus.NEEDS_CONFIRM,
      items: [{ fileId: 'a', extractedFiles: 2 }],
    });
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('never guesses between several names, and hands out no token', async () => {
    const preview = await (await build()).preview({ userId: 'u1', query: 'report' });
    expect(preview.status).toBe(FileManageDeleteStatus.CHOOSE);
    expect(redisStore.size).toBe(0);
  });

  it('asks rather than deletes when the scan did not read every match', async () => {
    stored = [setting('file.manage.scanMaxRows', '100')];
    files = Array.from({ length: 101 }, (_, n) => file(`f${String(n)}`, 'x.pdf'));
    const preview = await (await build()).preview({ userId: 'u1', query: 'x.pdf' });
    expect(preview).toMatchObject({ status: FileManageDeleteStatus.CHOOSE, hasMore: true });
  });

  it("answers not found for a name nobody has, and for another user's name", async () => {
    const preview = await (await build()).preview({ userId: 'u1', query: 'secret.pdf' });
    expect(preview).toEqual({ status: FileManageDeleteStatus.NOT_FOUND });
  });

  it("is 404 for a foreign id, even beside the user's own", async () => {
    const service = await build();
    await expect(service.preview({ userId: 'u1', fileIds: ['a', 'z'] })).rejects.toBeInstanceOf(
      EntityNotFoundException,
    );
    expect(redisStore.size).toBe(0);
  });

  it('refuses more files than the limit, with the number', async () => {
    stored = [setting('file.manage.deleteMaxFiles', '1')];
    await expect(
      (await build()).preview({ userId: 'u1', fileIds: ['a', 'b'] }),
    ).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED', details: { limit: 1, got: 2 } });
  });
});

describe('delete confirm', () => {
  it('deletes exactly the listed files, once', async () => {
    const service = await build();
    const confirmationToken = await confirmable(service, ['a', 'c']);
    const both = await Promise.allSettled([
      service.confirm({ userId: 'u1', confirmationToken }),
      service.confirm({ userId: 'u1', confirmationToken }),
    ]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(deleteFile.mock.calls).toEqual([
      ['a', 'u1'],
      ['c', 'u1'],
    ]);
  });

  it("is 404 for another user's token, which stays usable by its owner", async () => {
    const service = await build();
    const confirmationToken = await confirmable(service, ['a']);
    await expect(service.confirm({ userId: 'u2', confirmationToken })).rejects.toBeInstanceOf(
      EntityNotFoundException,
    );
    expect(deleteFile).not.toHaveBeenCalled();
    await expect(service.confirm({ userId: 'u1', confirmationToken })).resolves.toMatchObject({
      status: FileManageResultStatus.DELETED,
    });
  });

  it('refuses a made-up token', async () => {
    await expect(
      (await build()).confirm({ userId: 'u1', confirmationToken: 'nope' }),
    ).rejects.toMatchObject({ code: 'EXPIRED' });
  });

  it('lists every miss', async () => {
    const service = await build();
    const confirmationToken = await confirmable(service, ['a', 'b', 'c']);
    files = files.filter((f) => f.id !== 'c');
    deleteFile.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('disk'));
    await expect(service.confirm({ userId: 'u1', confirmationToken })).resolves.toEqual({
      status: FileManageResultStatus.PARTIAL,
      deleted: [{ fileId: 'a', filename: 'report.pdf' }],
      failed: [{ fileId: 'b', filename: 'report-old.pdf' }],
      alreadyGone: ['c'],
    });
  });
});

describe('request shape', () => {
  it('keeps very short names in any language and strips hidden characters', () => {
    for (const query of ['تقرير', 'отчёт', '報告書', 'रिपोर्ट', 'รายงาน', 'pdf']) {
      expect(fileManageSearchSchema.parse({ userId: 'u1', query }).query).toBe(
        query.normalize('NFC').replaceAll(/\p{Cf}/gu, ''),
      );
    }
    const hostile = ' "a\u202Eb\u0000.pdf" ';
    expect(fileManageSearchSchema.parse({ userId: 'u1', query: hostile }).query).toBe('ab.pdf');
  });

  it('rejects hostile and bulk delete requests', () => {
    const bad = [
      { userId: 'u1' },
      { userId: 'u1', query: '   ' },
      { userId: 'u1', query: '""' },
      { userId: 'u1', fileIds: [] },
      { userId: 'u1', fileIds: ['a'], query: 'a' },
      { userId: 'u1', all: true },
      { userId: 'u1', kind: 'pdf' },
      { userId: 'u1', query: 'x'.repeat(201) },
      { userId: 'u1', fileIds: Array.from({ length: 101 }, () => 'a') },
      { fileIds: ['a'] },
    ];
    for (const body of bad) {
      expect(fileManageDeletePreviewSchema.safeParse(body).success).toBe(false);
    }
    expect(fileManageDeleteConfirmSchema.safeParse({ userId: 'u1' }).success).toBe(false);
  });

  it('has every reply in all 13 locales', () => {
    const keys = Object.keys(FILE_MANAGE_TRANSLATIONS['en'] ?? {});
    expect(Object.keys(FILE_MANAGE_TRANSLATIONS)).toHaveLength(13);
    for (const replies of Object.values(FILE_MANAGE_TRANSLATIONS)) {
      expect(Object.keys(replies)).toEqual(keys);
    }
  });
});
