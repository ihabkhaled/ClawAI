import { BusinessException } from '../../errors/business.exception';
import { parseSevenZipListing } from '../archive-listing.utility';
import { resolveSafeOutputPath, validateEntries } from '../archive-policy.utility';
import { ArchiveFormat } from '../../enums/archive-format.enum';
import { displayEntryName } from '../display-entry-name.utility';
import type {
  ArchiveEntryHeader,
  ZipExtractionThresholds,
} from '../../../modules/files/types/zip-expansion.types';

const THRESHOLDS: ZipExtractionThresholds = {
  maxExtractedSizeMb: 50,
  maxEntryCount: 100,
  maxNestingDepth: 1,
  compressionRatioThreshold: 1000,
};

function header(name: string, isLink = false): ArchiveEntryHeader {
  return { name, size: 1, compressedSize: 1, isDirectory: false, encrypted: false, isLink };
}

// 2026-11-29: a tar entry name can be any length, and the refusal named it whole: a 200 KB log line
// and a 200 KB `extractionError` that chat then hands to the model.
describe('displayEntryName', () => {
  it('shows a name of up to 200 characters whole', () => {
    expect(displayEntryName('docs/report.txt')).toBe('docs/report.txt');
    expect(displayEntryName('a'.repeat(200))).toBe('a'.repeat(200));
  });

  it('cuts a longer name and says how long it was', () => {
    expect(displayEntryName('b'.repeat(201))).toBe(`${'b'.repeat(200)}... (201 characters)`);
    expect(displayEntryName('c'.repeat(200_000))).toHaveLength(
      200 + '... (200000 characters)'.length,
    );
  });
});

describe('a refusal of a hostile entry name carries a short name, and is still a refusal', () => {
  it('link shadowing', () => {
    const name = `${'a/'.repeat(100_000).slice(0, -1)}/z`;
    let caught: unknown;
    try {
      validateEntries([header('a', true), header(name)], THRESHOLDS);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BusinessException);
    const refusal = caught as BusinessException;
    expect(refusal.code).toBe('ZIP_PATH_TRAVERSAL');
    expect(refusal.message).toContain('through the link "a"');
    expect(refusal.message.length).toBeLessThan(400);
  });

  it('an unsafe path', () => {
    const name = `../${'x'.repeat(200_000)}`;
    let caught: unknown;
    try {
      validateEntries([header(name)], THRESHOLDS);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BusinessException);
    expect((caught as BusinessException).message.length).toBeLessThan(400);
  });

  it('a name under the limit is quoted as before', () => {
    expect(() => validateEntries([header('../etc/passwd')], THRESHOLDS)).toThrow(
      'Archive contains unsafe entry path: ../etc/passwd',
    );
  });
});

// Every other message that names an entry is cut the same way (2026-11-29, review): the listing
// parser, the output-path guard and the staged-size check quoted a 200,000-character name whole.
describe('the remaining entry-name messages are cut too', () => {
  const hostile = 'n'.repeat(200_000);

  it('a listing entry with a malformed or impossible size', () => {
    const block = (size: string): string =>
      [
        '--',
        'Path = x',
        'Type = 7z',
        '',
        '----------',
        `Path = ${hostile}`,
        `Size = ${size}`,
        '',
      ].join('\n');
    for (const size of ['12abc', '99999999999999999999']) {
      let caught: unknown;
      try {
        parseSevenZipListing(block(size), ArchiveFormat.SEVEN_ZIP);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(BusinessException);
      expect((caught as BusinessException).code).toBe('ARCHIVE_LISTING_INVALID');
      expect((caught as BusinessException).message.length).toBeLessThan(400);
    }
  });

  it('an output path that resolves outside the destination', () => {
    let caught: unknown;
    try {
      resolveSafeOutputPath('/safe/dest', `${'../'.repeat(20)}${hostile}`);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BusinessException);
    expect((caught as BusinessException).code).toBe('ZIP_PATH_TRAVERSAL');
    expect((caught as BusinessException).message.length).toBeLessThan(400);
  });
});
