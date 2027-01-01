// "No file may appear after": every write that makes a row for a user asks, under the account lock,
// whether that account was deleted (ADR-266). The lock itself is proven against a real PostgreSQL in
// the QA record; here the order and the refusal are.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import { PublishedArtifactsRepository } from '../../artifacts/repositories/published-artifacts.repository';
import { FilesRepository } from '../../files/repositories/files.repository';
import { FilesService } from '../../files/services/files.service';
import { DeletedAccountsRepository } from '../repositories/deleted-accounts.repository';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const { dirs } = vi.hoisted(() => ({ dirs: { storage: '' } }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ FILE_STORAGE_PATH: dirs.storage, FILE_RETENTION_DAYS: 0 }),
  },
}));

const fakePrisma = (deleted: boolean) => {
  const order: string[] = [];
  const transaction = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      order.push(strings.join('?').includes('_shared') ? 'lock:shared' : 'lock:exclusive');
      return 1;
    }),
    deletedAccount: {
      count: vi.fn(async () => {
        order.push('check');
        return deleted ? 1 : 0;
      }),
      createMany: vi.fn(async () => {
        order.push('tombstone');
        return { count: 1 };
      }),
    },
    file: {
      create: vi.fn(async () => {
        order.push('write');
        return { id: 'f1' };
      }),
      updateMany: vi.fn(async () => {
        order.push('link');
        return { count: 1 };
      }),
    },
    publishedArtifact: {
      create: vi.fn(async () => {
        order.push('write');
        return { id: 'p1' };
      }),
    },
  };
  const prisma = {
    $transaction: vi.fn(async (work: (client: typeof transaction) => Promise<unknown>) =>
      work(transaction),
    ),
  };
  return { prisma: prismaDouble(prisma), order, transaction };
};

const DATA = {
  userId: 'user-gone',
  filename: 'a.txt',
  mimeType: 'text/plain',
  sizeBytes: 1,
  storagePath: '/x',
};

describe('no file appears for a deleted account', () => {
  it('locks, then checks, then writes', async () => {
    const { prisma, order } = fakePrisma(false);

    await new FilesRepository(prisma).create(DATA);

    expect(order).toEqual(['lock:shared', 'check', 'write']);
  });

  it('makes no file row', async () => {
    const { prisma, transaction } = fakePrisma(true);

    await expect(new FilesRepository(prisma).create(DATA)).resolves.toBeNull();
    expect(transaction.file.create).not.toHaveBeenCalled();
  });

  it('links no archive entry, as for an archive that is gone', async () => {
    const { prisma, transaction } = fakePrisma(true);

    await expect(
      new FilesRepository(prisma).createExtractedChild(DATA, 'parent', 'a.txt'),
    ).resolves.toBeNull();
    expect(transaction.file.updateMany).not.toHaveBeenCalled();
    expect(transaction.file.create).not.toHaveBeenCalled();
  });

  it('publishes no page', async () => {
    const { prisma, transaction } = fakePrisma(true);

    await expect(
      new PublishedArtifactsRepository(prisma).create({ userId: 'user-gone' } as never),
    ).resolves.toBeNull();
    expect(transaction.publishedArtifact.create).not.toHaveBeenCalled();
  });

  it('records the deletion under the exclusive lock, and never for an empty user id', async () => {
    const { prisma, order } = fakePrisma(false);
    const repository = new DeletedAccountsRepository(prisma);

    await repository.record({
      userId: 'user-gone',
      eventId: 'e',
      deletedAt: '2026-12-03T00:00:00Z',
    });

    expect(order).toEqual(['lock:exclusive', 'tombstone']);
    await expect(
      repository.record({ userId: '', eventId: 'e', deletedAt: '2026-12-03T00:00:00Z' }),
    ).resolves.toBe(false);
    expect(order).toEqual(['lock:exclusive', 'tombstone']);
  });

  it('keeps no bytes of an upload that finished after the account was deleted', async () => {
    dirs.storage = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-late-upload-'));
    const { prisma } = fakePrisma(true);
    const service = new FilesService(
      new FilesRepository(prisma),
      {} as never,
      { publish: vi.fn() } as never,
      {
        runAllChecks: vi.fn().mockResolvedValue({ passed: true, checks: [] }),
        getSanitizedFilename: (name: string) => name,
      } as never,
      {} as never,
      { processFile: vi.fn() } as never,
      {} as never,
    );
    const content = Buffer.from('late bytes').toString('base64');

    await expect(
      service.uploadFile('user-gone', {
        filename: 'late.txt',
        mimeType: 'text/plain',
        sizeBytes: 10,
        content,
      }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_DELETED', status: HttpStatus.GONE });
    await expect(
      service.storeImage({
        userId: 'user-gone',
        filename: 'late.png',
        mimeType: 'image/png',
        base64Data: content,
      }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_DELETED' });

    expect(fs.readdirSync(dirs.storage)).toEqual([]);
    fs.rmSync(dirs.storage, { recursive: true, force: true });
  });
});
