import { describe, expect, it } from 'vitest';

import { ARCHIVE_TRANSLATIONS } from '@/lib/i18n/locales/archive-translations';
import { readArchiveResult } from '@/utilities/archive-result.utility';
import { fileFailureText } from '@/utilities/file-failure.utility';

const METADATA = {
  archiveResult: {
    code: 'DELIVERED',
    sourceName: 'a.7z',
    outputName: 'a-protected.zip',
    encrypted: true,
    fileCount: 3,
    skippedCount: 1,
    skipped: [{ path: 'bad.exe', status: 'SKIPPED_UNSAFE' }],
  },
  deliveredFileIds: ['out-1'],
};

describe('readArchiveResult', () => {
  it('reads a stored result with its delivered file', () => {
    expect(readArchiveResult(METADATA)).toMatchObject({
      code: 'DELIVERED',
      outputName: 'a-protected.zip',
      encrypted: true,
      skippedPaths: ['bad.exe'],
      fileIds: ['out-1'],
    });
  });

  it.each([null, {}, { archiveResult: 'x' }, { archiveResult: { code: 'NOT_A_CODE' } }])(
    'is null for %j',
    (metadata) => {
      expect(readArchiveResult(metadata as Record<string, unknown> | null)).toBeNull();
    },
  );
});

describe('archive translations', () => {
  const english = ARCHIVE_TRANSLATIONS.en;

  it.each(Object.entries(ARCHIVE_TRANSLATIONS))(
    'has every string and placeholder in %s',
    (_locale, strings) => {
      for (const [code, text] of Object.entries(english.results)) {
        const translated = strings.results[code as keyof typeof english.results];
        expect(translated, code).toBeTruthy();
        const placeholders = (value: string): string[] => (value.match(/\{\w+\}/gu) ?? []).sort();
        expect(placeholders(translated), code).toEqual(placeholders(text));
      }
      expect(strings.skippedNote).toContain('{count}');
      expect(strings.reasonNote).toContain('{reason}');
    },
  );
});

describe('fileFailureText', () => {
  it('translates a known code and leaves an unknown one to the server text', () => {
    const t = (key: string): string => `t:${key}`;

    expect(fileFailureText('STORAGE_TIMEOUT', t)).toBe('t:archive.fileFailures.STORAGE_TIMEOUT');
    expect(fileFailureText('SOMETHING_ELSE', t)).toBeNull();
    expect(fileFailureText(undefined, t)).toBeNull();
  });
});
