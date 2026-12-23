// What chat asks of an uploaded archive (ADR-312), round-tripped on REAL archives: built by 7-Zip,
// opened by the real expansion (ZipCrypto, AES, encrypted headers), re-packed by the real engine and
// read back byte for byte. Only the database, ClamAV and RabbitMQ are faked.

import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { crc32 } from 'node:zlib';
import { vi } from 'vitest';
import type { StoredSettingRow } from '@claw/shared-settings';
import SevenZip from '7z-wasm';
import {
  ArchiveOperationAction,
  ArchiveOutputFormat,
  ArchiveOutputProtection,
  ArchiveResultCode,
} from '@claw/shared-types';
import { type RabbitMQService } from '@claw/shared-rabbitmq';
import { ArchiveOperationService } from '../archive-operation.service';
import { ArchiveEntriesService } from '../archive-entries.service';
import { type FilesService } from '../files.service';
import { ZipExpansionManager } from '../../managers/zip-expansion.manager';
import { ArchiveRepackManager } from '../../managers/archive-repack.manager';
import { type FileSecurityManager } from '../../managers/file-security.manager';
import { type FileProcessingManager } from '../../managers/file-processing.manager';
import { type FilesRepository } from '../../repositories/files.repository';
import { type FileChunksRepository } from '../../repositories/file-chunks.repository';
import { type ClamavClient } from '../../../../infrastructure/clamav/clamav.client';
import { type File, FileIngestionStatus } from '../../../../generated/prisma';
import { archiveExpansionSlots } from '../../../../common/utilities/whole-file-memory-budget.utility';
import { buildWithSevenZip } from '../../../../common/utilities/__tests__/__fixtures__/archive-fixtures';
import {
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { type ArchiveOperationRequest } from '../../types/archive-operation.types';
import { FakeEntitlements } from '../../../file-transform/__tests__/support/transform-app.helper';
import { fileSlots } from '../../__tests__/support/file-slots.helper';

const { dirs } = vi.hoisted(() => ({ dirs: { root: '', storage: '', staging: '' } }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn(() => ({
      ZIP_TEMP_EXTRACTION_PATH: dirs.staging,
      FILE_STORAGE_PATH: dirs.storage,
    })),
  },
}));

const USER = 'user-1';
const SOURCE_PASSWORD = 'open sesame 42';
const NEW_PASSWORD = 'Made-up#Pass7';

const FILES: Record<string, Buffer> = {
  'readme.txt': Buffer.from('plain words\r\nwith a second line\n'),
  'deep/er/est/numbers.csv': Buffer.from('a,b\n1,2\n'),
  'مجلد/ملف عربي.txt': Buffer.from('محتوى الملف\n'),
  'bin/random.bin': randomBytes(70_000),
  '.hidden': Buffer.from('dot file'),
  '-dash.txt': Buffer.from('dash'),
  'empty.txt': Buffer.alloc(0),
};

type Variant = [label: string, format: string, switches: string[], password: string | undefined];

const VARIANTS: Variant[] = [
  ['a plain zip', 'zip', [], undefined],
  ['a ZipCrypto zip', 'zip', [`-p${SOURCE_PASSWORD}`, '-mem=ZipCrypto'], SOURCE_PASSWORD],
  ['an AES-256 zip', 'zip', [`-p${SOURCE_PASSWORD}`, '-mem=AES256'], SOURCE_PASSWORD],
  ['a plain 7z', '7z', [], undefined],
  ['a password 7z', '7z', [`-p${SOURCE_PASSWORD}`], SOURCE_PASSWORD],
  ['a 7z with encrypted headers', '7z', [`-p${SOURCE_PASSWORD}`, '-mhe=on'], SOURCE_PASSWORD],
  ['a 7z with an Arabic password', '7z', ['-pكلمة سر 12'], 'كلمة سر 12'],
  ['a tar', 'tar', [], undefined],
];

const RAR_FIXTURES = path.resolve(
  import.meta.dirname,
  '../../../../common/utilities/__tests__/__fixtures__/rar',
);

const twoFiles = (crc: number): Record<string, number> => ({
  'stest1.txt': crc,
  'stest2.txt': crc,
});
const NESTED = {
  'sub/dir2/file2.txt': 0xc904a4c7,
  'sub/with space/long fn.txt': 0x71b7247d,
  'sub/üȵĩöḋè/file.txt': 0x2fec89c1,
  'sub/dir1/file1.txt': 0xe229f704,
};

type RarCase = [name: string, locked: boolean, crcByName: Record<string, number>];

const RAR_CASES: RarCase[] = [
  ['rar202-comment-psw.rar', true, { 'FILE1.TXT': 0x7a197dba, 'FILE2.TXT': 0x785fc3e3 }],
  ['rar3-comment-hpsw.rar', true, { 'file1.txt': 0, 'file2.txt': 0 }],
  ['rar3-solid.rar', false, twoFiles(0xc5b7e6a2)],
  ['rar3-subdirs.rar', false, NESTED],
  ['rar5-psw.rar', true, twoFiles(0xc5b7e6a2)],
  ['rar5-hpsw.rar', true, twoFiles(0xc5b7e6a2)],
  ['rar5-solid.rar', false, twoFiles(0xc5b7e6a2)],
  ['rar5-subdirs.rar', false, NESTED],
];

const SEVEN_ZIP_MIME: Record<string, string> = {
  rar: 'application/vnd.rar',
  zip: 'application/zip',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
};

async function unzip(
  bytes: Buffer,
  password: string,
): Promise<{ files: Map<string, Buffer>; listing: string }> {
  const lines: string[] = [];
  const open = async () =>
    SevenZip({ print: (line: string) => lines.push(line), printErr: () => {} });
  const previousExitCode = process.exitCode;
  const lister = await open();
  lister.FS.writeFile('/a.zip', new Uint8Array(bytes));
  lister.callMain(['l', '-slt', `-p${password}`, '/a.zip']);
  const listing = lines.join('\n');
  const engine = await open();
  engine.FS.writeFile('/a.zip', new Uint8Array(bytes));
  try {
    engine.callMain(['x', '-y', `-p${password}`, '-o/out', '/a.zip']);
  } catch {
    // A wrong password ends the run with an error; what was written is still read below.
  }
  process.exitCode = previousExitCode;
  const files = new Map<string, Buffer>();
  const walk = (dir: string, prefix: string): void => {
    for (const name of engine.FS.readdir(dir).filter((n: string) => n !== '.' && n !== '..')) {
      const full = `${dir}/${name}`;
      if (engine.FS.isDir(engine.FS.stat(full).mode)) walk(full, `${prefix}${name}/`);
      else files.set(`${prefix}${name}`, Buffer.from(engine.FS.readFile(full)));
    }
  };
  try {
    walk('/out', '');
  } catch {
    // Nothing was written.
  }
  return { files, listing };
}

describe('ArchiveOperationService on real archives', () => {
  let rows: Map<string, File>;
  let delivered: Map<string, Buffer>;
  let deliveredFrom: unknown[];
  let scannedNames: string[];
  let security: { runAllChecks: ReturnType<typeof vi.fn> };
  let clamav: { ping: ReturnType<typeof vi.fn> };
  let service: ArchiveOperationService;
  let auth: FakeEntitlements;
  let redis: Map<string, string>;
  let settings: ReturnType<typeof createSettingsReader>;
  let storedSettings: StoredSettingRow[];
  let sequence: number;

  beforeEach(() => {
    dirs.root = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-archop-'));
    dirs.storage = path.join(dirs.root, 'storage');
    dirs.staging = path.join(dirs.root, 'staging');
    fs.mkdirSync(dirs.storage);
    fs.mkdirSync(dirs.staging);
    rows = new Map();
    delivered = new Map();
    deliveredFrom = [];
    scannedNames = [];
    sequence = 0;
    security = {
      runAllChecks: vi.fn(async (filename: string) => {
        scannedNames.push(filename);
        return { passed: !filename.includes('eicar'), checks: [] };
      }),
    };
    clamav = { ping: vi.fn().mockResolvedValue(true) };

    const children = (parent: string): File[] =>
      [...rows.values()]
        .filter((row) => row.parentFileId === parent)
        .sort((a, b) => (a.archivePath ?? '').localeCompare(b.archivePath ?? ''));
    const update = (id: string, data: Partial<File>): void => {
      const row = rows.get(id);
      if (row) rows.set(id, { ...row, ...data });
    };
    const repository = {
      createExtractedChild: vi.fn(
        async (data: Partial<File>, parentFileId: string, archivePath: string) => {
          sequence += 1;
          const child = {
            ...data,
            id: `child-${String(sequence)}`,
            parentFileId,
            archivePath,
            isExtracted: true,
            content: null,
            extractedText: null,
            extractionError: null,
            extractionMetadata: null,
          } as unknown as File;
          rows.set(child.id, child);
          return child;
        },
      ),
      isLiveRow: vi.fn(async (id: string) => rows.has(id)),
      findExtractedChildPaths: vi.fn(async (id: string) =>
        children(id).map((child) => ({ id: child.id, archivePath: child.archivePath })),
      ),
      recordExtractionMetadata: vi.fn(async (id: string, extractionMetadata: unknown) => {
        update(id, { extractionMetadata } as Partial<File>);
      }),
      saveExtractionResult: vi.fn(
        async (
          id: string,
          result: {
            extractedText: string | null;
            extractionError: string | null;
            status: FileIngestionStatus;
          },
        ) => {
          update(id, {
            extractedText: result.extractedText,
            extractionError: result.extractionError,
            ingestionStatus: result.status,
          });
        },
      ),
      findExtractionState: vi.fn(async (id: string) => rows.get(id) ?? null),
      findExtractedText: vi.fn(async () => null),
      findForUnlockRetry: vi.fn(async (id: string) => rows.get(id) ?? null),
      findArchiveState: vi.fn(async (id: string) => rows.get(id) ?? null),
      findArchiveParent: vi.fn(async (id: string) => rows.get(id) ?? null),
      findArchiveChildren: vi.fn(async (id: string) => children(id)),
      countArchiveChildren: vi.fn(async (id: string) => children(id).length),
      countChildrenByParent: vi.fn(async () => new Map<string, number>()),
      findArchiveChildFiles: vi.fn(async (id: string, userId: string, limit: number) =>
        children(id)
          .filter((child) => child.userId === userId)
          .slice(0, limit),
      ),
    } as unknown as FilesRepository;

    auth = new FakeEntitlements();
    redis = new Map();
    storedSettings = [];
    settings = createSettingsReader(async () => storedSettings);
    const expansion = new ZipExpansionManager(
      security as unknown as FileSecurityManager,
      repository,
      { deleteByFileId: vi.fn().mockResolvedValue(0) } as unknown as FileChunksRepository,
      {
        processFile: vi.fn(),
        updateIngestionStatus: vi.fn(),
      } as unknown as FileProcessingManager,
      { publish: vi.fn() } as unknown as RabbitMQService,
      settings,
    );
    const filesService = {
      storeArchiveOutput: vi.fn(
        async (data: { filename: string; stagedPath: string; provenance?: unknown }) => {
          deliveredFrom.push(data.provenance);
          const fileId = `out-${String(delivered.size + 1)}`;
          delivered.set(fileId, fs.readFileSync(data.stagedPath));
          return { fileId, filename: data.filename };
        },
      ),
    } as unknown as FilesService;
    service = new ArchiveOperationService(
      repository,
      filesService,
      new ArchiveEntriesService(repository, expansion),
      expansion,
      new ArchiveRepackManager(),
      clamav as unknown as ClamavClient,
      settings,
      fileSlots(auth, redis),
      auth as never,
    );
  });

  // Finding 3: packing and extraction are file work, and file work takes a daily slot.
  describe('the daily slot', () => {
    const reservation = { userMessageId: 'message-1', operationIndex: 0, regenerateCounter: 0 };
    const KEY = 'file:message-1:0:0';
    const plain = async (): Promise<string> =>
      upload(await buildWithSevenZip('zip', FILES, []), 'zip');

    it.each([ArchiveOperationAction.REPACKAGE, ArchiveOperationAction.EXTRACT])(
      'counts one for %s, and a repeat gets the same file',
      async (action) => {
        const id = await plain();
        const made = await run(id, { action, reservation });

        expect(made.code).toBe(ArchiveResultCode.DELIVERED);
        expect([...auth.holds]).toEqual([[KEY, 'CONSUMED']]);
        expect(await run(id, { action, reservation })).toEqual(made);
        expect(delivered.size).toBe(action === ArchiveOperationAction.REPACKAGE ? 1 : 0);
        expect([...auth.holds]).toEqual([[KEY, 'CONSUMED']]);
      },
    );

    it('counts nothing for opening an archive, or for a password that does not fit', async () => {
      const id = await plain();
      await run(id, { action: ArchiveOperationAction.UNLOCK, reservation });
      const locked = await upload(
        await buildWithSevenZip('zip', FILES, [`-p${SOURCE_PASSWORD}`, '-mem=AES256']),
        'zip',
      );
      const refused = await run(locked, { passwords: ['not it'], reservation });

      expect(refused.code).toBe(ArchiveResultCode.WRONG_PASSWORD);
      expect(auth.reserved).toEqual([]);
    });

    it('packs nothing when the plan allows no more, and says the numbers', async () => {
      auth.denied = { reason: 'FEATURE_TRIAL_EXHAUSTED', used: 20, limit: 20, window: 'DAY' };

      expect(await run(await plain(), { reservation })).toMatchObject({
        code: ArchiveResultCode.FAILED,
        planLimit: { used: 20, limit: 20, window: 'DAY' },
      });
      expect(delivered.size).toBe(0);
    });

    // Money test 2026-12-22: an extract for an account without FILES_USE took a daily slot and made a file.
    it.each([ArchiveOperationAction.EXTRACT, ArchiveOperationAction.REPACKAGE])(
      'does %s for nobody without the file permission, takes no slot and makes nothing',
      async (action) => {
        auth.permissions = [];

        expect(await run(await plain(), { action, reservation })).toMatchObject({
          code: ArchiveResultCode.FAILED,
          reasonCode: 'FILES_NOT_ALLOWED',
        });
        expect(auth.reserved).toEqual([]);
        expect(delivered.size).toBe(0);
      },
    );

    it('refuses, and works nothing, while the permissions cannot be read', async () => {
      auth.isDown = true;

      expect(await run(await plain(), { reservation })).toMatchObject({
        code: ArchiveResultCode.FAILED,
        reasonCode: 'PERMISSIONS_UNREAD',
      });
      expect(auth.reserved).toEqual([]);
    });

    it('answers a foreign archive as not found before it says anything about permissions', async () => {
      auth.permissions = [];
      const id = await plain();

      await expect(run(id, { userId: 'someone-else', reservation })).rejects.toMatchObject({
        status: 404,
      });
    });

    it('answers a repeat while the first still packs as still processing', async () => {
      auth.holds.set(KEY, 'RESERVED');

      expect((await run(await plain(), { reservation })).code).toBe(
        ArchiveResultCode.STILL_PROCESSING,
      );
      expect(delivered.size).toBe(0);
    });

    it('a caller that leaves while it waits to pack is not packed for, and pays nothing', async () => {
      const id = await plain();
      const others = new AbortController();
      const busy = archiveExpansionSlots.run(1, () => once(others.signal, 'abort'));
      const stop = new AbortController();
      const asked = run(id, { reservation }, stop.signal);
      await vi.waitFor(() => expect(archiveExpansionSlots.queued).toBe(1));

      stop.abort();

      await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
      expect(archiveExpansionSlots.queued).toBe(0);
      expect(auth.reasons).toEqual(['CANCELLED']);
      others.abort();
      await busy;
      expect(delivered.size).toBe(0);
    });

    it('a caller that leaves behind another request for the same archive never starts', async () => {
      const id = await plain();
      const stop = new AbortController();
      const first = run(id, { reservation });
      const second = run(id, { reservation: { ...reservation, operationIndex: 5 } }, stop.signal);
      stop.abort();

      await expect(second).rejects.toMatchObject({ name: 'AbortError' });
      expect((await first).code).toBe(ArchiveResultCode.DELIVERED);
      expect(auth.reserved).toEqual([KEY]);
    });
  });

  afterEach(() => {
    fs.rmSync(dirs.root, { recursive: true, force: true });
  });

  // An uploaded archive as it is right after upload expanded it (locked ones stay locked).
  const upload = async (
    bytes: Buffer,
    format: string,
    filename = `source.${format}`,
  ): Promise<string> => {
    const storagePath = path.join(dirs.storage, `upload-${String((sequence += 1))}.${format}`);
    fs.writeFileSync(storagePath, bytes);
    const id = `archive-${String(sequence)}`;
    rows.set(id, {
      id,
      userId: USER,
      filename,
      mimeType: SEVEN_ZIP_MIME[format] ?? 'application/zip',
      sizeBytes: bytes.length,
      storagePath,
      content: null,
      extractedText: null,
      extractionError: null,
      extractionMetadata: null,
      ingestionStatus: FileIngestionStatus.PENDING,
      retentionExpiresAt: null,
      parentFileId: null,
      archivePath: null,
      isExtracted: false,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    } as unknown as File);
    await (
      service as unknown as { zipExpansionManager: ZipExpansionManager }
    ).zipExpansionManager.expandArchive(rows.get(id) as File);
    return id;
  };

  const run = (
    fileId: string,
    over: Partial<ArchiveOperationRequest> = {},
    signal?: AbortSignal,
  ): ReturnType<ArchiveOperationService['run']> =>
    service.run(
      {
        fileId,
        userId: USER,
        action: ArchiveOperationAction.REPACKAGE,
        passwords: [],
        protection: ArchiveOutputProtection.NONE,
        ...over,
      },
      signal,
    );

  it('a re-packed archive keeps the origin of the uploaded one', async () => {
    const id = await upload(await buildWithSevenZip('zip', FILES, []), 'zip');
    const provenance = { origin: 'platform', platform: 'youtube' };
    rows.set(id, { ...(rows.get(id) as File), provenance });

    await run(id);

    expect(deliveredFrom).toEqual([provenance]);
  });

  describe.each(VARIANTS)('%s', (_label, format, switches, password) => {
    const given = password === undefined ? [] : ['not this one', password];

    it('is re-packed into a plain ZIP with every file byte for byte', async () => {
      const id = await upload(await buildWithSevenZip(format, FILES, switches), format);

      const result = await run(id, { passwords: given });

      expect(result.code).toBe(ArchiveResultCode.DELIVERED);
      expect(result.fileCount).toBe(Object.keys(FILES).length);
      expect(result.skippedCount).toBe(0);
      const output = delivered.get(result.output?.fileId ?? '') as Buffer;
      const { files } = await unzip(output, '');
      expect([...files.keys()].sort()).toEqual(Object.keys(FILES).sort());
      for (const [name, bytes] of Object.entries(FILES)) {
        expect(files.get(name)?.equals(bytes), name).toBe(true);
      }
      expect(scannedNames.length).toBeGreaterThanOrEqual(Object.keys(FILES).length);
    });

    it('is re-packed with AES-256 under the new password', async () => {
      const id = await upload(await buildWithSevenZip(format, FILES, switches), format);

      const result = await run(id, {
        passwords: given,
        protection: ArchiveOutputProtection.PASSWORD,
        outputPassword: NEW_PASSWORD,
      });

      expect(result.code).toBe(ArchiveResultCode.DELIVERED);
      expect(result.output?.encrypted).toBe(true);
      expect(result.output?.filename).toBe('source-protected.zip');
      const output = delivered.get(result.output?.fileId ?? '') as Buffer;
      const opened = await unzip(output, NEW_PASSWORD);
      expect(opened.listing).toContain('AES-256');
      for (const [name, bytes] of Object.entries(FILES)) {
        expect(opened.files.get(name)?.equals(bytes), name).toBe(true);
      }
      const refused = await unzip(output, 'a wrong one');
      expect(refused.files.get('readme.txt')?.equals(FILES['readme.txt'] as Buffer) ?? false).toBe(
        false,
      );
    });

    it.runIf(password !== undefined)(
      'says a password is needed, or wrong, and makes no file',
      async () => {
        const id = await upload(await buildWithSevenZip(format, FILES, switches), format);

        expect((await run(id)).code).toBe(ArchiveResultCode.PASSWORD_REQUIRED);
        expect((await run(id, { passwords: ['nope', 'still not'] })).code).toBe(
          ArchiveResultCode.WRONG_PASSWORD,
        );
        expect(delivered.size).toBe(0);
        // A wrong guess does not spoil the next, right one.
        expect((await run(id, { passwords: [password as string] })).code).toBe(
          ArchiveResultCode.DELIVERED,
        );
      },
    );
  });

  describe.each(VARIANTS)('%s asked back as 7z', (_label, format, switches, password) => {
    const given = password === undefined ? [] : [password];

    it('is a 7z with every file byte for byte', async () => {
      const id = await upload(await buildWithSevenZip(format, FILES, switches), format);

      const result = await run(id, { passwords: given, format: ArchiveOutputFormat.SEVEN_ZIP });

      expect(result.code).toBe(ArchiveResultCode.DELIVERED);
      expect(result.output?.filename).toMatch(/\.7z$/u);
      const output = delivered.get(result.output?.fileId ?? '') as Buffer;
      expect(output.subarray(0, 6)).toEqual(Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]));
      const { files } = await unzip(output, '');
      for (const [name, bytes] of Object.entries(FILES)) {
        expect(files.get(name)?.equals(bytes), name).toBe(true);
      }
    });

    it('is AES-256 with encrypted names when protected, under an Arabic password too', async () => {
      const id = await upload(await buildWithSevenZip(format, FILES, switches), format);

      const result = await run(id, {
        passwords: given,
        format: ArchiveOutputFormat.SEVEN_ZIP,
        protection: ArchiveOutputProtection.PASSWORD,
        outputPassword: 'كلمة سر 7',
      });

      expect(result.code).toBe(ArchiveResultCode.DELIVERED);
      expect(result.output).toMatchObject({ encrypted: true, weakEncryption: false });
      const output = delivered.get(result.output?.fileId ?? '') as Buffer;
      expect(output.includes(Buffer.from('readme.txt', 'utf16le'))).toBe(false);
      const opened = await unzip(output, 'كلمة سر 7');
      expect(opened.listing).toContain('7zAES');
      for (const [name, bytes] of Object.entries(FILES)) {
        expect(opened.files.get(name)?.equals(bytes), name).toBe(true);
      }
      expect((await unzip(output, 'a wrong one')).files.get('readme.txt')?.length ?? 0).toBe(0);
    });
  });

  it('writes ZipCrypto, marked weak, only when Windows Explorer must open the ZIP', async () => {
    const id = await upload(await buildWithSevenZip('zip', FILES), 'zip');

    const result = await run(id, {
      protection: ArchiveOutputProtection.PASSWORD,
      outputPassword: NEW_PASSWORD,
      windowsCompatible: true,
    });

    expect(result.output).toMatchObject({ encrypted: true, weakEncryption: true });
    const output = delivered.get(result.output?.fileId ?? '') as Buffer;
    const opened = await unzip(output, NEW_PASSWORD);
    expect(opened.listing).toContain('ZipCrypto');
    expect(opened.listing).not.toContain('AES');
    for (const [name, bytes] of Object.entries(FILES)) {
      expect(opened.files.get(name)?.equals(bytes), name).toBe(true);
    }
  });

  it('makes nothing when a format it cannot create is asked for', async () => {
    const id = await upload(await buildWithSevenZip('zip', FILES), 'zip');

    const result = await run(id, { format: ArchiveOutputFormat.UNSUPPORTED });

    expect(result.code).toBe(ArchiveResultCode.OUTPUT_FORMAT_UNSUPPORTED);
    expect(delivered.size).toBe(0);
  });

  it('packs even a single file when a format is named', async () => {
    const id = await upload(await buildWithSevenZip('zip', { 'only.txt': 'one' }), 'zip');

    const result = await run(id, {
      action: ArchiveOperationAction.EXTRACT,
      format: ArchiveOutputFormat.SEVEN_ZIP,
    });

    expect(result.output?.filename).toBe('source.7z');
  });

  // Archives made by RARLAB's own rar, from the rarfile project (see __fixtures__/rar/LICENSE).
  // The expected CRC-32 of every file is the one rarfile reads from the archive headers; rar5-psw
  // keeps a keyed checksum there, so it carries the plain one its sibling rar5-hpsw shows.
  describe.each(RAR_CASES)('%s', (name, locked, expected) => {
    const bytes = fs.readFileSync(path.join(RAR_FIXTURES, name));

    it.each([ArchiveOutputFormat.ZIP, ArchiveOutputFormat.SEVEN_ZIP])(
      'opens and comes back as %s with every file byte for byte',
      async (format) => {
        const id = await upload(bytes, 'rar', name);

        const result = await run(id, { passwords: locked ? ['password'] : [], format });

        expect(result.code).toBe(ArchiveResultCode.DELIVERED);
        const output = delivered.get(result.output?.fileId ?? '') as Buffer;
        const { files } = await unzip(output, '');
        const crcs = Object.fromEntries([...files].map(([file, data]) => [file, crc32(data)]));
        expect(crcs).toEqual(expected);
      },
    );

    it.runIf(locked)('says a password is needed, or wrong, and makes no file', async () => {
      const id = await upload(bytes, 'rar', name);

      expect((await run(id)).code).toBe(ArchiveResultCode.PASSWORD_REQUIRED);
      expect((await run(id, { passwords: ['not it'] })).code).toBe(
        ArchiveResultCode.WRONG_PASSWORD,
      );
      expect(delivered.size).toBe(0);
    });
  });

  it('protects the new ZIP with the source password when the same one is asked for', async () => {
    const bytes = await buildWithSevenZip('7z', FILES, [`-p${SOURCE_PASSWORD}`]);
    const id = await upload(bytes, '7z', 'Reports 2025.7zip');

    const result = await run(id, {
      passwords: ['wrong', SOURCE_PASSWORD],
      protection: ArchiveOutputProtection.SOURCE,
    });

    expect(result.code).toBe(ArchiveResultCode.DELIVERED);
    expect(result.sourcePasswordIndex).toBe(1);
    expect(result.output?.filename).toBe('Reports 2025-protected.zip');
    const output = delivered.get(result.output?.fileId ?? '') as Buffer;
    expect((await unzip(output, SOURCE_PASSWORD)).files.size).toBe(Object.keys(FILES).length);
  });

  it('works on an archive the dialog already opened, proving the password again for SAME', async () => {
    const bytes = await buildWithSevenZip('zip', FILES, [`-p${SOURCE_PASSWORD}`, '-mem=AES256']);
    const id = await upload(bytes, 'zip');
    expect((await run(id, { passwords: [SOURCE_PASSWORD] })).code).toBe(
      ArchiveResultCode.DELIVERED,
    );
    const rowCount = rows.size;

    const plain = await run(id);
    const same = await run(id, { protection: ArchiveOutputProtection.SOURCE });

    expect(plain.code).toBe(ArchiveResultCode.DELIVERED);
    expect(plain.output?.filename).toBe('source-repacked.zip');
    expect(same.code).toBe(ArchiveResultCode.PASSWORD_REQUIRED);
    // Nothing was extracted a second time.
    expect(rows.size).toBe(rowCount);
  });

  it('asks which password the new ZIP gets, and refuses one a ZIP cannot hold', async () => {
    const id = await upload(await buildWithSevenZip('zip', FILES), 'zip');

    const none = await run(id, { protection: ArchiveOutputProtection.PASSWORD });
    const arabic = await run(id, {
      protection: ArchiveOutputProtection.PASSWORD,
      outputPassword: 'كلمة سر',
    });
    const sameOfPlain = await run(id, { protection: ArchiveOutputProtection.SOURCE });

    expect(none.code).toBe(ArchiveResultCode.NEW_PASSWORD_NEEDED);
    expect(arabic.code).toBe(ArchiveResultCode.NEW_PASSWORD_UNSUPPORTED);
    expect(sameOfPlain.code).toBe(ArchiveResultCode.NEW_PASSWORD_NEEDED);
    expect(delivered.size).toBe(0);
  });

  it('hands back the one file of a one-file archive as itself', async () => {
    const id = await upload(
      await buildWithSevenZip('7z', { 'only.pdf': Buffer.from('%PDF-1.4 made up') }),
      '7z',
    );

    const result = await run(id, { action: ArchiveOperationAction.EXTRACT });

    expect(result.output).toMatchObject({ filename: 'only.pdf', encrypted: false });
    expect(delivered.size).toBe(0);
    expect(rows.get(result.output?.fileId ?? '')?.parentFileId).toBe(id);
  });

  describe('an archive of several files, taken apart', () => {
    const extract = { action: ArchiveOperationAction.EXTRACT };

    it.each([undefined, SOURCE_PASSWORD])(
      'hands back every file as itself (password: %s)',
      async (password) => {
        const lock = password === undefined ? [] : [`-p${password}`];
        const id = await upload(await buildWithSevenZip('7z', FILES, lock), '7z');

        const { code, output, fileCount } = await run(id, {
          ...extract,
          passwords: password === undefined ? [] : [password],
        });

        expect(code).toBe(ArchiveResultCode.DELIVERED);
        const handed = [output, ...(output?.others ?? [])];
        expect(handed).toHaveLength(fileCount);
        expect(handed.every((one) => rows.get(one?.fileId ?? '')?.parentFileId === id)).toBe(true);
        expect(new Set(handed.map((one) => one?.fileId)).size).toBe(Object.keys(FILES).length);
        expect(delivered.size).toBe(0);
      },
    );

    it('makes one ZIP when there are more than an admin allows, or a password is asked', async () => {
      storedSettings = [storedRow('file.archive.looseMaxFiles', '2')];
      const id = await upload(await buildWithSevenZip('zip', FILES), 'zip');
      const many = await run(id, extract);

      expect(many.output?.filename).toBe('source-repacked.zip');
      expect(many.output?.others).toBeUndefined();
      const locked = await run(id, {
        ...extract,
        protection: ArchiveOutputProtection.PASSWORD,
        outputPassword: NEW_PASSWORD,
      });
      expect(locked.output?.encrypted).toBe(true);
    });

    it('hands back only the files that are named, never one of another archive', async () => {
      const id = await upload(await buildWithSevenZip('zip', FILES), 'zip');
      const other = await upload(await buildWithSevenZip('zip', { 'x.txt': 'x' }), 'zip');
      const list = async (of: string): Promise<string[]> =>
        (
          (await run(of, { action: ArchiveOperationAction.UNLOCK, withFiles: true })).files ?? []
        ).map(({ fileId }) => fileId);
      const [first = '', second = ''] = await list(id);
      const [foreign = ''] = await list(other);

      const made = await run(id, { ...extract, only: [second, foreign] });
      expect(made).toMatchObject({ fileCount: 1, output: { fileId: second } });
      expect(made.output?.others).toBeUndefined();
      expect((await run(other, { ...extract, only: [first] })).code).toBe(
        ArchiveResultCode.NOTHING_TO_PACK,
      );
    });

    it('lists what is inside for UNLOCK only when it is asked', async () => {
      const id = await upload(await buildWithSevenZip('zip', FILES), 'zip');
      const unlock = { action: ArchiveOperationAction.UNLOCK };

      expect((await run(id, unlock)).files).toBeUndefined();
      const { files = [] } = await run(id, { ...unlock, withFiles: true });
      expect(files.map(({ filename }) => filename)).toContain('numbers.csv');
      expect(files).toHaveLength(Object.keys(FILES).length);
    });
  });

  it('opens and reports an archive without packing anything for UNLOCK', async () => {
    const bytes = await buildWithSevenZip('7z', FILES, [`-p${SOURCE_PASSWORD}`, '-mhe=on']);
    const id = await upload(bytes, '7z');

    const result = await run(id, {
      action: ArchiveOperationAction.UNLOCK,
      passwords: [SOURCE_PASSWORD],
    });

    expect(result.code).toBe(ArchiveResultCode.UNLOCKED);
    expect(result.fileCount).toBe(Object.keys(FILES).length);
    expect(delivered.size).toBe(0);
  });

  it('says there is nothing to pack in an empty ZIP', async () => {
    const empty = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(18)]);
    const id = await upload(empty, 'zip');

    const result = await run(id);

    expect([ArchiveResultCode.NOTHING_TO_PACK, ArchiveResultCode.REFUSED]).toContain(result.code);
    expect(delivered.size).toBe(0);
  });

  it('keeps a bomb refused', async () => {
    // LZMA shrinks zeros far past the ratio limit.
    const id = await upload(
      await buildWithSevenZip('7z', { 'zeros.bin': Buffer.alloc(40 * 1024 * 1024) }, ['-mx=9']),
      '7z',
    );

    const result = await run(id);

    expect(result.code).toBe(ArchiveResultCode.REFUSED);
    expect(result.reasonCode).toBe('ZIP_BOMB_RATIO');
    expect(delivered.size).toBe(0);
  });

  it('never packs an entry whose path climbs out', async () => {
    const good = await buildWithSevenZip('zip', { 'aa_bb_cc.txt': 'escape', 'ok.txt': 'fine' });
    const hostile = Buffer.from(
      good.toString('latin1').replaceAll('aa_bb_cc.txt', '../../cc.txt'),
      'latin1',
    );
    const id = await upload(hostile, 'zip');

    const result = await run(id);

    expect([ArchiveResultCode.REFUSED, ArchiveResultCode.DELIVERED]).toContain(result.code);
    for (const output of delivered.values()) {
      expect([...(await unzip(output, '')).files.keys()]).toEqual(['ok.txt']);
    }
    expect(fs.readdirSync(dirs.root).sort()).toEqual(['staging', 'storage']);
  });

  it('leaves out a file the scanner refuses and names it', async () => {
    const id = await upload(
      await buildWithSevenZip('zip', { 'eicar.txt': 'bad', 'ok.txt': 'fine' }),
      'zip',
    );

    const result = await run(id);

    expect(result.code).toBe(ArchiveResultCode.DELIVERED);
    expect(result.skippedCount).toBe(1);
    expect(result.skipped[0]?.path).toBe('eicar.txt');
    const output = delivered.get(result.output?.fileId ?? '') as Buffer;
    expect([...(await unzip(output, '')).files.keys()]).toEqual(['ok.txt']);
  });

  it('names only as many left-out files as the setting says, and counts them all', async () => {
    storedSettings = [storedRow('file.archive.replySkippedMaxNames', '1')];
    await settings.refresh();
    const id = await upload(
      await buildWithSevenZip('zip', { 'eicar-1.txt': 'bad', 'eicar-2.txt': 'bad', 'ok.txt': 'a' }),
      'zip',
    );

    const result = await run(id);

    expect(result.skippedCount).toBe(2);
    expect(result.skipped).toHaveLength(1);
  });

  it('does not open a locked archive while the scanner is down', async () => {
    const bytes = await buildWithSevenZip('7z', FILES, [`-p${SOURCE_PASSWORD}`, '-mhe=on']);
    const id = await upload(bytes, '7z');
    clamav.ping.mockResolvedValue(false);
    const before = rows.size;

    const result = await run(id, { passwords: [SOURCE_PASSWORD] });

    expect(result.code).toBe(ArchiveResultCode.SCANNER_UNAVAILABLE);
    expect(rows.size).toBe(before);
    expect(delivered.size).toBe(0);
  });

  it('keeps a nested archive as the file it is', async () => {
    const inner = await buildWithSevenZip('zip', { 'inner.txt': 'inside' });
    const id = await upload(await buildWithSevenZip('zip', { 'nested.zip': inner }), 'zip');

    const result = await run(id);

    const output = delivered.get(result.output?.fileId ?? '') as Buffer;
    expect((await unzip(output, '')).files.get('nested.zip')?.equals(inner)).toBe(true);
  });

  it('answers another user as if the file did not exist', async () => {
    const id = await upload(await buildWithSevenZip('zip', FILES), 'zip');

    await expect(run(id, { userId: 'someone-else' })).rejects.toThrow(/not found/iu);
    await expect(service.getState(id, 'someone-else')).rejects.toThrow(/not found/iu);
    expect(delivered.size).toBe(0);
  });

  it.each([
    ['7z', [`-p${SOURCE_PASSWORD}`, '-mhe=on'], true],
    ['zip', [`-p${SOURCE_PASSWORD}`, '-mem=AES256'], true],
    ['zip', [], false],
  ] as const)(
    'says whether a %s it packed itself is locked (%j)',
    async (format, options, locked) => {
      const id = await upload(await buildWithSevenZip(format, FILES, [...options]), format);
      // What storeArchiveOutput writes: finished, and never opened.
      const { COMPLETED: ingestionStatus } = FileIngestionStatus;
      const own = { ingestionStatus, extractionMetadata: null, extractionError: null };
      rows.set(id, { ...(rows.get(id) as File), ...own });

      expect(await service.getState(id, USER)).toMatchObject({ isArchive: true, locked });
    },
  );

  it('leaves no staging directory behind', async () => {
    const id = await upload(await buildWithSevenZip('zip', FILES), 'zip');

    await run(id);

    expect(fs.readdirSync(dirs.staging).filter((name) => name.startsWith('repack-'))).toEqual([]);
  });
});
