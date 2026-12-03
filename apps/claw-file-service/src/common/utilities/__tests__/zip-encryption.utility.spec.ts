// Encrypted ZIP entries could never be unlocked: the password stopped before the ZIP reader. Every
// archive here is built and opened by the real engines.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ArchiveEntryStatus } from '../../enums/archive-entry-status.enum';
import { BusinessException } from '../../errors/business.exception';
import { validateAndExtractArchive } from '../archive-extraction.utility';
import { buildWithSevenZip, writeTempArchive } from './__fixtures__/archive-fixtures';
import type {
  ZipExtractionResult,
  ZipExtractionThresholds,
} from '../../../modules/files/types/zip-expansion.types';

const MB = 1024 * 1024;
const THRESHOLDS: ZipExtractionThresholds = {
  maxExtractedSizeMb: 5,
  maxEntryCount: 100,
  maxNestingDepth: 3,
  compressionRatioThreshold: 1000,
};
const PASSWORD = 'correct horse battery';
const METHODS = ['ZipCrypto', 'AES128', 'AES192', 'AES256'];
const LOCAL_HEADER = 0x04_03_4b_50;
const CENTRAL_HEADER = 0x02_01_4b_50;

const created: string[] = [];

const open = async (
  bytes: Buffer,
  password?: string,
  thresholds: ZipExtractionThresholds = THRESHOLDS,
): Promise<{ result: ZipExtractionResult; dir: string }> => {
  const archivePath = writeTempArchive(bytes, 'locked.zip');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-zipenc-'));
  created.push(path.dirname(archivePath), dir);
  const result = await validateAndExtractArchive(
    archivePath,
    dir,
    thresholds,
    { depth: 1, budget: { remainingBytes: thresholds.maxExtractedSizeMb * MB } },
    { archiveFilename: 'locked.zip', password },
  );
  return { result, dir };
};

const failureOf = async (promise: Promise<unknown>): Promise<BusinessException> => {
  const error = await promise.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(BusinessException);
  return error as BusinessException;
};

/** public.txt readable, docs/secret.txt behind the password. */
const mixed = async (method: string, secret = 'the secret text'): Promise<Buffer> => {
  const plain = await buildWithSevenZip('zip', { 'public.txt': 'the public text' });
  return buildWithSevenZip(
    'zip',
    { 'docs/secret.txt': secret },
    [`-p${PASSWORD}`, `-mem=${method}`],
    plain,
  );
};

const contents = (result: ZipExtractionResult): Record<string, string> =>
  Object.fromEntries(
    result.entries.map((entry) => [entry.archivePath, fs.readFileSync(entry.path, 'utf8')]),
  );

/** Rewrites every declared unpacked size to `size`. */
const lieAboutSize = (bytes: Buffer, size: number): Buffer => {
  const lie = Buffer.from(bytes);
  for (let at = 0; at + 4 <= lie.length; at += 1) {
    const signature = lie.readUInt32LE(at);
    if (signature === LOCAL_HEADER) lie.writeUInt32LE(size, at + 22);
    if (signature === CENTRAL_HEADER) lie.writeUInt32LE(size, at + 24);
  }
  return lie;
};

afterAll(() => {
  for (const target of created) fs.rmSync(target, { recursive: true, force: true });
});

describe.each(METHODS)('a ZIP encrypted with %s', (method) => {
  it('skips the encrypted entry when no password is given', async () => {
    const { result } = await open(await mixed(method));

    expect(contents(result)).toEqual({ 'public.txt': 'the public text' });
    expect(result.encryptedEntryCount).toBe(1);
  });

  it('delivers every entry with the right password', async () => {
    const { result } = await open(await mixed(method), PASSWORD);

    expect(contents(result)).toEqual({
      'public.txt': 'the public text',
      'docs/secret.txt': 'the secret text',
    });
    expect(result.encryptedEntryCount).toBe(0);
    expect(result.fileEntryCount).toBe(2);
  });

  it('reports a wrong password as ARCHIVE_ENCRYPTED, without the password in the error', async () => {
    const error = await failureOf(open(await mixed(method), 'not the one'));

    expect(error.code).toBe('ARCHIVE_ENCRYPTED');
    expect(JSON.stringify(error.getResponse())).not.toContain('not the one');
  });
});

describe('an encrypted ZIP stays bounded', () => {
  const bomb = 'A'.repeat(2 * MB);

  it('refuses a compression-ratio bomb even with the right password', async () => {
    const bytes = await mixed('AES256', bomb);

    const error = await failureOf(
      open(bytes, PASSWORD, { ...THRESHOLDS, compressionRatioThreshold: 20 }),
    );

    expect(error.code).toBe('ZIP_BOMB_RATIO');
  });

  it('refuses entries past the size cap even with the right password', async () => {
    const bytes = await mixed('ZipCrypto', bomb);

    const error = await failureOf(open(bytes, PASSWORD, { ...THRESHOLDS, maxExtractedSizeMb: 1 }));

    expect(error.code).toBe('ZIP_BOMB_RATIO');
  });

  it('never writes past the size an encrypted entry declares', async () => {
    const bytes = lieAboutSize(
      await buildWithSevenZip('zip', { 'big.txt': bomb }, [`-p${PASSWORD}`, '-mem=AES256']),
      100,
    );
    const archivePath = writeTempArchive(bytes, 'lie.zip');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-zipenc-lie-'));
    created.push(path.dirname(archivePath), dir);

    await failureOf(
      validateAndExtractArchive(
        archivePath,
        dir,
        THRESHOLDS,
        { depth: 1, budget: { remainingBytes: THRESHOLDS.maxExtractedSizeMb * MB } },
        { archiveFilename: 'lie.zip', password: PASSWORD },
      ),
    );

    const written = path.join(dir, 'big.txt');
    expect(fs.existsSync(written) ? fs.statSync(written).size : 0).toBeLessThanOrEqual(100);
  });

  it('still skips an encrypted entry that is larger than one upload may be', async () => {
    const { result } = await open(await mixed('AES256', 'A'.repeat(51 * MB)), PASSWORD, {
      ...THRESHOLDS,
      maxExtractedSizeMb: 500,
      compressionRatioThreshold: 100_000,
    });

    expect(result.skippedEntries.map((entry) => entry.status)).toEqual([
      ArchiveEntryStatus.SKIPPED_TOO_LARGE,
    ]);
  });
});

describe('only a password problem reads as a wrong password', () => {
  it('reports a wrong password on a 7z with an encrypted file list as ARCHIVE_ENCRYPTED', async () => {
    const bytes = await buildWithSevenZip('7z', { 'a.txt': 'alpha' }, ['-pSECRET', '-mhe=on']);
    const archivePath = writeTempArchive(bytes, 'headers.7z');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-zipenc-headers-'));
    created.push(path.dirname(archivePath), dir);

    const error = await failureOf(
      validateAndExtractArchive(
        archivePath,
        dir,
        THRESHOLDS,
        { depth: 1, budget: { remainingBytes: MB } },
        { archiveFilename: 'headers.7z', password: 'guess' },
      ),
    );

    expect(error.code).toBe('ARCHIVE_ENCRYPTED');
  });

  it('reports a damaged archive as ZIP_EXPANSION_FAILED even when a password was given', async () => {
    const whole = await buildWithSevenZip('7z', { 'a.txt': 'alpha' }, ['-pSECRET']);
    const archivePath = writeTempArchive(whole.subarray(0, whole.length - 20), 'cut.7z');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-zipenc-cut-'));
    created.push(path.dirname(archivePath), dir);

    const error = await failureOf(
      validateAndExtractArchive(
        archivePath,
        dir,
        THRESHOLDS,
        { depth: 1, budget: { remainingBytes: MB } },
        { archiveFilename: 'cut.7z', password: 'SECRET' },
      ),
    );

    expect(error.code).toBe('ZIP_EXPANSION_FAILED');
  });
});
