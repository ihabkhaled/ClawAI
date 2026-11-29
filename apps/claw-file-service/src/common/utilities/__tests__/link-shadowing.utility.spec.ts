import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BusinessException } from '../../errors/business.exception';
import { validateAndExtractArchive } from '../archive-extraction.utility';
import { validateEntries } from '../archive-policy.utility';
import { buildLinkPathIndex, findShadowingLink } from '../link-shadowing.utility';
import { buildTar, writeTempArchive } from './__fixtures__/archive-fixtures';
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

/** The ancestor list archive-policy built before 2026-11-29: `a/b/c` → `a/b/c`, `a/b`, `a`. */
function oldPathAndAncestors(entryPath: string): string[] {
  const segments = entryPath.split('/');
  return segments.map((_segment, index) => segments.slice(0, segments.length - index).join('/'));
}

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

const SEGMENTS = ['a', 'b', 'ab', '', '.', 'x y', 'é', 'A'];

function randomPath(random: () => number): string {
  const depth = Math.floor(random() * 6);
  return Array.from(
    { length: depth + 1 },
    () => SEGMENTS[Math.floor(random() * SEGMENTS.length)] ?? 'a',
  ).join('/');
}

function header(name: string, isLink = false): ArchiveEntryHeader {
  return { name, size: 1, compressedSize: 1, isDirectory: false, encrypted: false, isLink };
}

describe('findShadowingLink', () => {
  it('answers what the old ancestor list answered, on 20,000 entries', () => {
    const random = rng(2026);
    for (let index = 0; index < 20_000; index += 1) {
      const links = new Set(
        Array.from({ length: Math.floor(random() * 4) }, () => randomPath(random)),
      );
      const entryPath = randomPath(random);
      const expected =
        links.size === 0
          ? undefined
          : oldPathAndAncestors(entryPath).find((candidate) => links.has(candidate));
      const actual =
        links.size === 0 ? undefined : findShadowingLink(entryPath, buildLinkPathIndex(links));
      expect({ entryPath, links: [...links], actual }).toEqual({
        entryPath,
        links: [...links],
        actual: expected,
      });
    }
  });

  it('confirms a hash hit by the text, so a collision is never a false refusal', () => {
    // Base 1 makes the hash the sum of the codes, so `ab` and `ba` collide on purpose.
    const sum = 'a'.charCodeAt(0) + 'b'.charCodeAt(0);
    expect(findShadowingLink('ab/x', { base: 1, byHash: new Map([[sum, ['ba']]]) })).toBe(
      undefined,
    );
    expect(findShadowingLink('ab/x', { base: 1, byHash: new Map([[sum, ['ba', 'ab']]]) })).toBe(
      'ab',
    );
  });

  it('returns the longest link first, as the old list order did', () => {
    const index = buildLinkPathIndex(new Set(['a', 'a/b']));
    expect(findShadowingLink('a/b/c', index)).toBe('a/b');
    expect(findShadowingLink('a/bc', index)).toBe('a');
    expect(findShadowingLink('ab', index)).toBe(undefined);
  });
});

describe('validateEntries stays linear on hostile entry names', () => {
  it('a 200,000-character a/a/a… name beneath a link is refused in under 500 ms', () => {
    const name = 'a/'.repeat(100_000).slice(0, -1);
    const started = performance.now();
    expect(() => validateEntries([header('a', true), header(name)], THRESHOLDS)).toThrow(
      BusinessException,
    );
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('a name of 200,000 slashes between two letters passes in under 500 ms', () => {
    const name = `a${'/'.repeat(200_000)}b`;
    const started = performance.now();
    expect(() => validateEntries([header('zz', true), header(name)], THRESHOLDS)).not.toThrow();
    expect(performance.now() - started).toBeLessThan(500);
  });
});

// node-stream-zip refuses a ZIP entry name past about 1 KB, so a long name reaches the policy
// through the 7-Zip engine: a tar carries any length in a pax header.
describe('a real tar upload with a link and a 200,000-character entry name', () => {
  const created: string[] = [];
  afterAll(() => {
    for (const target of created) fs.rmSync(target, { recursive: true, force: true });
  });

  it('is refused through validateAndExtractArchive without building every ancestor', async () => {
    const longName = `${'a/'.repeat(100_000).slice(0, -1)}/z`;
    const bytes = buildTar([
      { name: 'a', type: '2', link: '/etc' },
      { name: longName, data: 'x' },
    ]);
    const archivePath = writeTempArchive(bytes, 'hostile.tar');
    created.push(path.dirname(archivePath));
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-link-shadow-'));
    created.push(dest);

    const started = performance.now();
    const outcome = await validateAndExtractArchive(
      archivePath,
      dest,
      THRESHOLDS,
      { depth: 1, budget: { remainingBytes: 50 * 1024 * 1024 } },
      { archiveFilename: 'hostile.tar' },
    ).catch((error: unknown) => error);
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(outcome).toBeInstanceOf(BusinessException);
    expect((outcome as BusinessException).code).toBe('ZIP_PATH_TRAVERSAL');
    expect((outcome as BusinessException).message).toContain('through the link "a"');
  });
});
