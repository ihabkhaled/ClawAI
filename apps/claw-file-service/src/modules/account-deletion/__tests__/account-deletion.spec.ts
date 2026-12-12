// Deleting an account must delete that user's files (ADR-266): uploads, generated files, archive
// entries, chunks, disk bytes, half-finished uploads and published pages; never another user's; and
// nothing may appear afterwards. Real FileRemovalManager, ChunkedUploadManager and disk.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventPattern } from '@claw/shared-types';
import { type Mock, vi } from 'vitest';
import { ChunkedUploadManager } from '../../files/managers/chunked-upload.manager';
import { createDefaultSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { FileRemovalManager } from '../../files/managers/file-removal.manager';
import {
  ACCOUNT_PURGE_FILE_BATCH_SIZE,
  ACCOUNT_PURGE_MAX_FILE_BATCHES,
  ACCOUNT_PURGE_SETTLE_MS,
} from '../constants/account-deletion.constants';
import { AccountDeletionConsumer } from '../consumers/account-deletion.consumer';
import { AccountStanding } from '../enums/account-standing.enum';
import { AccountPurgeManager } from '../managers/account-purge.manager';
import { PendingDeletionManager } from '../managers/pending-deletion.manager';
import { AccountDeletionService } from '../services/account-deletion.service';

const { dirs } = vi.hoisted(() => ({ dirs: { storage: '' } }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ FILE_STORAGE_PATH: dirs.storage }) },
}));

type Row = {
  id: string;
  userId: string;
  filename: string;
  storagePath: string;
  sizeBytes: number;
  retentionExpiresAt: Date | null;
  parentFileId: string | null;
};

type Account = {
  accountHash: string;
  userId: string;
  eventId: string;
  attempts: number;
  createdAt: Date;
  nextAttemptAt: Date;
  purgedAt: Date | null;
};

const EVENT = {
  eventId: 'evt-1',
  userId: 'user-gone',
  deletedAt: '2026-12-03T10:00:00.000Z',
};

const T0 = new Date('2026-12-03T10:00:00.000Z');
const later = (ms: number): Date => new Date(T0.getTime() + ms);

describe('account deletion removes the user files', () => {
  let rows: Row[];
  let artifacts: { id: string; userId: string }[];
  let accounts: Account[];
  let accountRepo: Record<
    'record' | 'anonymiseSettingsActor' | 'findDue' | 'reschedule' | 'complete' | 'discard',
    Mock
  >;
  let existence: { standing: Mock };
  let rabbit: { publish: Mock; subscribe: Mock };
  let chunked: ChunkedUploadManager;
  let purge: AccountPurgeManager;
  let service: AccountDeletionService;
  let kick: Mock;

  const addFile = (id: string, userId: string, parentFileId: string | null = null): Row => {
    const storagePath = path.join(dirs.storage, `${id}.bin`);
    fs.writeFileSync(storagePath, id);
    const row: Row = {
      id,
      userId,
      filename: `${id}.txt`,
      storagePath,
      sizeBytes: 1,
      retentionExpiresAt: null,
      parentFileId,
    };
    rows.push(row);
    return row;
  };

  const openUpload = (userId: string): string => {
    const status = chunked.init(userId, {
      filename: 'big.txt',
      mimeType: 'text/plain',
      sizeBytes: 3,
      totalChunks: 1,
    });
    chunked.receiveChunk(userId, status.uploadId, 0, Buffer.from('abc').toString('base64'));
    return path.join(dirs.storage, '.chunk-sessions', status.uploadId);
  };

  beforeEach(() => {
    dirs.storage = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-account-purge-'));
    rows = [];
    artifacts = [];
    accounts = [];

    const files = {
      markForRemoval: vi.fn(async () => {}),
      findChildrenForRemoval: vi.fn(async (parentFileId: string, userId: string) =>
        rows.filter((row) => row.parentFileId === parentFileId && row.userId === userId),
      ),
      deleteIfPresent: vi.fn(async (id: string) => {
        const index = rows.findIndex((row) => row.id === id);
        if (index < 0) return false;
        rows.splice(index, 1);
        return true;
      }),
      findRemovableByUser: vi.fn(async (userId: string, afterId: string, limit: number) =>
        rows
          .filter((row) => row.userId === userId && row.id > afterId)
          .sort((a, b) => a.id.localeCompare(b.id))
          .slice(0, limit),
      ),
      countByOwner: vi.fn(
        async (userId: string) => rows.filter((row) => row.userId === userId).length,
      ),
    };
    const artifactRepo = {
      deleteByUser: vi.fn(async (userId: string, limit: number) => {
        const doomed = artifacts.filter((item) => item.userId === userId).slice(0, limit);
        artifacts = artifacts.filter((item) => !doomed.includes(item));
        return doomed.length;
      }),
    };
    accountRepo = {
      record: vi.fn(async (event: typeof EVENT) => {
        if (accounts.some((item) => item.accountHash === event.userId)) return false;
        accounts.push({
          accountHash: event.userId,
          userId: event.userId,
          eventId: event.eventId,
          attempts: 0,
          createdAt: T0,
          nextAttemptAt: T0,
          purgedAt: null,
        });
        return true;
      }),
      findDue: vi.fn(async (now: Date, limit: number) =>
        accounts
          .filter((item) => item.purgedAt === null && item.nextAttemptAt <= now)
          .slice(0, limit),
      ),
      reschedule: vi.fn(async (hash: string, nextAttemptAt: Date, attempts: number) => {
        const found = accounts.find((item) => item.accountHash === hash);
        if (found) Object.assign(found, { nextAttemptAt, attempts });
      }),
      complete: vi.fn(async (hash: string, now: Date) => {
        const found = accounts.find((item) => item.accountHash === hash);
        if (found) found.purgedAt = now;
      }),
      anonymiseSettingsActor: vi.fn(async () => {}),
      discard: vi.fn(async (hash: string) => {
        accounts = accounts.filter((item) => item.accountHash !== hash);
      }),
    };
    existence = { standing: vi.fn(async () => AccountStanding.GONE) };
    rabbit = { publish: vi.fn(), subscribe: vi.fn() };
    chunked = new ChunkedUploadManager(
      createDefaultSettingsReader(),
      new FileMediaMetricsService(),
    );
    const removal = new FileRemovalManager(
      files as never,
      {
        deleteByFileId: vi.fn(async () => 0),
      } as never,
    );
    purge = new AccountPurgeManager(
      accountRepo as never,
      files as never,
      removal,
      chunked,
      artifactRepo as never,
      rabbit as never,
      existence as never,
      new PendingDeletionManager(),
    );
    // The handler also starts a pass at once; here each test runs its passes itself.
    kick = vi.fn(async () => {});
    service = new AccountDeletionService(
      accountRepo as never,
      { runDue: kick } as never,
      new PendingDeletionManager(),
    );
  });

  afterEach(() => {
    fs.rmSync(dirs.storage, { recursive: true, force: true });
  });

  it('subscribes to user.deleted and rethrows a failure so the broker retries', async () => {
    const handle = vi.fn().mockRejectedValue(new Error('database down'));
    const consumer = new AccountDeletionConsumer(rabbit as never, { handle } as never);

    await consumer.onModuleInit();
    const [pattern, handler] = rabbit.subscribe.mock.calls[0] as [
      string,
      (event: unknown) => Promise<void>,
    ];

    expect(pattern).toBe(EventPattern.USER_DELETED);
    await expect(handler(EVENT)).rejects.toThrow('Account deletion processing failed');
  });

  it('refuses a malformed event and one without a user id', async () => {
    await expect(service.handle({ eventId: 'e', userId: '', deletedAt: 'x' })).rejects.toThrow();
    await expect(service.handle({ eventId: 'e', deletedAt: EVENT.deletedAt })).rejects.toThrow();
    expect(accountRepo.record).not.toHaveBeenCalled();
  });

  it('removes files, entries, bytes, half-finished uploads and published pages of that user only', async () => {
    const upload = addFile('a-upload', 'user-gone');
    const entry = addFile('b-entry', 'user-gone', 'a-upload');
    const generated = addFile('c-generated', 'user-gone');
    const other = addFile('d-other', 'user-stays');
    const staged = openUpload('user-gone');
    const otherStaged = openUpload('user-stays');
    artifacts = [
      { id: 'page-1', userId: 'user-gone' },
      { id: 'page-2', userId: 'user-stays' },
    ];

    await service.handle(EVENT);
    await purge.runDue(T0);

    expect(rows.map((row) => row.id)).toEqual(['d-other']);
    for (const gone of [upload, entry, generated]) {
      expect(fs.existsSync(gone.storagePath)).toBe(false);
    }
    expect(fs.existsSync(other.storagePath)).toBe(true);
    expect(fs.existsSync(staged)).toBe(false);
    expect(fs.existsSync(otherStaged)).toBe(true);
    expect(artifacts).toEqual([{ id: 'page-2', userId: 'user-stays' }]);
    const deleted = rabbit.publish.mock.calls.filter(
      (call) => call[0] === EventPattern.FILE_DELETED,
    );
    expect(deleted.map((call) => (call[1] as { fileId: string }).fileId).sort()).toEqual([
      'a-upload',
      'b-entry',
      'c-generated',
    ]);
  });

  it('clears the erased admin from the settings registry, and tries again when that fails', async () => {
    addFile('a', 'user-gone');
    accountRepo.anonymiseSettingsActor.mockRejectedValueOnce(new Error('database down'));

    await service.handle(EVENT);
    await purge.runDue(T0);

    expect(accountRepo.anonymiseSettingsActor).toHaveBeenCalledWith('user-gone');
    expect(rows.map((row) => row.id)).toEqual(['a']);
    expect(accounts[0]?.purgedAt).toBeNull();

    await purge.runDue(new Date(T0.getTime() + 24 * 60 * 60 * 1000));

    expect(accountRepo.anonymiseSettingsActor).toHaveBeenCalledTimes(2);
    expect(rows.map((row) => row.id)).toEqual([]);
  });

  it('is idempotent: the same event twice removes each file once', async () => {
    addFile('a', 'user-gone');

    await service.handle(EVENT);
    await service.handle(EVENT);
    expect(kick).toHaveBeenCalledTimes(2);
    await purge.runDue(T0);
    await purge.runDue(T0);

    expect(accounts).toHaveLength(1);
    expect(rabbit.publish).toHaveBeenCalledTimes(1);
  });

  it('keeps going past a file that cannot be removed, and retries it later', async () => {
    const stuck = addFile('a-stuck', 'user-gone');
    addFile('b-fine', 'user-gone');
    // A directory where the file should be: unlink fails for real.
    fs.rmSync(stuck.storagePath);
    fs.mkdirSync(stuck.storagePath);

    await service.handle(EVENT);
    await purge.runDue(T0);

    expect(rows.map((row) => row.id)).toEqual(['a-stuck']);
    expect(accounts[0]).toMatchObject({ attempts: 1, purgedAt: null });
    expect(accounts[0]?.nextAttemptAt.getTime()).toBeGreaterThan(T0.getTime());

    fs.rmdirSync(stuck.storagePath);
    await purge.runDue(later(ACCOUNT_PURGE_SETTLE_MS));

    expect(rows).toEqual([]);
    expect(accounts[0]?.purgedAt).not.toBeNull();
  });

  it('takes a bounded number per pass and comes back for the rest', async () => {
    const perPass = ACCOUNT_PURGE_FILE_BATCH_SIZE * ACCOUNT_PURGE_MAX_FILE_BATCHES;
    for (let index = 0; index < perPass + 1; index += 1) {
      rows.push({
        id: `f${String(index).padStart(6, '0')}`,
        userId: 'user-gone',
        filename: 'x',
        storagePath: path.join(dirs.storage, `missing-${String(index)}`),
        sizeBytes: 1,
        retentionExpiresAt: null,
        parentFileId: null,
      });
    }

    await service.handle(EVENT);
    await purge.runDue(T0);
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(accounts[0]?.purgedAt).toBeNull();

    await purge.runDue(T0);
    expect(rows).toEqual([]);
  });

  it('stays open for the settle time, and removes what was staged meanwhile', async () => {
    await service.handle(EVENT);
    await purge.runDue(T0);
    expect(accounts[0]?.purgedAt).toBeNull();

    // A request still holding a live access token stages a chunk after the first pass.
    const lateUpload = openUpload('user-gone');
    await purge.runDue(later(ACCOUNT_PURGE_SETTLE_MS));

    expect(fs.existsSync(lateUpload)).toBe(false);
    expect(accounts[0]?.purgedAt).not.toBeNull();
  });

  it('removes the files even when upload folders are broken, and retries the stuck one', async () => {
    addFile('a', 'user-gone');
    const unreadable = path.join(
      dirs.storage,
      '.chunk-sessions',
      '00000000-0000-4000-8000-000000000000',
    );
    const staged = openUpload('user-gone');
    const second = openUpload('user-gone');
    // Valid JSON that is not a manifest: reading its owner throws.
    fs.mkdirSync(unreadable, { recursive: true });
    fs.writeFileSync(path.join(unreadable, 'manifest.json'), 'null');
    const stuck = vi.spyOn(chunked, 'cleanup').mockImplementationOnce(() => {
      throw new Error('EACCES');
    });

    await service.handle(EVENT);
    await purge.runDue(T0);

    expect(rows).toEqual([]);
    expect([staged, second].filter((dir) => fs.existsSync(dir))).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ attempts: 1, purgedAt: null });

    stuck.mockRestore();
    await purge.runDue(later(ACCOUNT_PURGE_SETTLE_MS));

    expect(fs.existsSync(staged) || fs.existsSync(second)).toBe(false);
    expect(accounts[0]?.purgedAt).not.toBeNull();
  });

  it('removes the files when the staging area itself cannot be listed', async () => {
    addFile('a', 'user-gone');
    fs.writeFileSync(path.join(dirs.storage, '.chunk-sessions'), 'not a directory');

    await service.handle(EVENT);
    await purge.runDue(T0);

    expect(rows).toEqual([]);
    expect(accounts[0]).toMatchObject({ attempts: 1, purgedAt: null });
  });

  it('keeps a deletion it cannot record, through restarts, until the database takes it', async () => {
    addFile('a', 'user-gone');
    const working = accountRepo.record.getMockImplementation() as (event: unknown) => unknown;
    accountRepo.record.mockRejectedValue(new Error('database down'));

    // Acknowledged: the broker may forget it now.
    await expect(service.handle(EVENT)).resolves.toBeUndefined();
    for (let pass = 0; pass < 5; pass += 1) {
      await purge.runDue(T0);
    }
    expect(rows).toHaveLength(1);

    accountRepo.record.mockImplementation(working as never);
    // A fresh process: only the disk remembers.
    await purge.runDue(T0);

    expect(rows).toEqual([]);
    expect(accounts).toHaveLength(1);
    expect(fs.readdirSync(path.join(dirs.storage, '.pending-deletions'))).toEqual([]);
  });

  it('still purges recorded deletions when the pending folder cannot be listed', async () => {
    addFile('a', 'user-gone');
    await service.handle(EVENT);
    fs.writeFileSync(path.join(dirs.storage, '.pending-deletions'), 'not a directory');

    await purge.runDue(T0);

    expect(rows).toEqual([]);
  });

  it('leaves the event with the broker when neither the database nor the disk can keep it', async () => {
    accountRepo.record.mockRejectedValue(new Error('database down'));
    fs.writeFileSync(path.join(dirs.storage, '.pending-deletions'), 'not a directory');

    await expect(service.handle(EVENT)).rejects.toThrow();
  });

  it('removes nothing while auth cannot confirm the account is gone, and keeps trying', async () => {
    addFile('a', 'user-gone');
    const staged = openUpload('user-gone');
    artifacts = [{ id: 'page-1', userId: 'user-gone' }];
    existence.standing.mockResolvedValue(AccountStanding.UNKNOWN);

    await service.handle(EVENT);
    await purge.runDue(T0);
    await purge.runDue(later(ACCOUNT_PURGE_SETTLE_MS));

    expect(existence.standing).toHaveBeenCalledWith('user-gone');
    expect(rows).toHaveLength(1);
    expect(artifacts).toHaveLength(1);
    expect(fs.existsSync(staged)).toBe(true);
    expect(accounts[0]).toMatchObject({ attempts: 2, purgedAt: null });

    existence.standing.mockResolvedValue(AccountStanding.GONE);
    await purge.runDue(later(ACCOUNT_PURGE_SETTLE_MS * 2));

    expect(rows).toEqual([]);
  });

  it('drops a deletion auth contradicts, without touching anything', async () => {
    const file = addFile('a', 'user-gone');
    existence.standing.mockResolvedValue(AccountStanding.EXISTS);

    await service.handle(EVENT);
    await purge.runDue(T0);

    expect(fs.existsSync(file.storagePath)).toBe(true);
    expect(rows).toHaveLength(1);
    expect(accounts).toEqual([]);
  });
});
