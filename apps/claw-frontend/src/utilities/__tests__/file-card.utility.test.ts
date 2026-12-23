import { FileErrorCode, FileLossNote } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';
import type { FileErrorParams } from '@/types/file-card.types';
import type { TranslateFunction } from '@/types/i18n.types';
import {
  displayFileName,
  fileErrorDetail,
  formatFileSizeForLocale,
  isRetryableFileError,
} from '@/utilities/file-card.utility';
import { fileFailureText } from '@/utilities/file-failure.utility';

const translate =
  (locale: Locale): TranslateFunction =>
  (key, params) =>
    resolveTranslation(getDictionary(locale), key, params);
const t = translate(Locale.EN);
const placeholders = (text: string): string[] => (text.match(/\{\w+\}/gu) ?? []).sort();
const english = getDictionary(Locale.EN).chat.fileCard;

const QUEUE_AND_RENDER_CODES = [
  'FILE_GENERATION_BUSY',
  'FILE_GENERATION_NOT_RETRYABLE',
  'FILE_RETRY_LIMIT',
  'FILE_ALLOWANCE_EXHAUSTED',
  'CONTENT_TRUNCATED',
  'EMPTY_CONTENT',
];

describe('file error codes', () => {
  it.each([...Object.values(FileErrorCode), ...QUEUE_AND_RENDER_CODES])(
    'has a sentence for %s in every language',
    (code) => {
      for (const locale of Object.values(Locale)) {
        const sentence = fileFailureText(code, translate(locale));
        expect(sentence, `${locale} ${code}`).toBeTruthy();
        // A missing key would come back as the key itself.
        expect(sentence, `${locale} ${code}`).not.toMatch(/^(?:chat|archive)\./u);
      }
    },
  );

  it.each(Object.values(Locale))('has every loss note and plural form in %s', (locale) => {
    const strings = getDictionary(locale).chat.fileCard;
    expect(Object.keys(strings.lossNotes).sort()).toEqual(Object.values(FileLossNote).sort());
    expect(placeholders(strings.unknownError)).toEqual(placeholders(english.unknownError));
    expect(placeholders(strings.limitDetail)).toEqual(['{got}', '{limit}']);
    expect(placeholders(strings.allowanceUsed)).toEqual(['{limit}', '{used}']);
    for (const form of new Intl.PluralRules(locale).resolvedOptions().pluralCategories) {
      expect(strings.minutesLeft[form]).toContain('{count}');
    }
  });
});

describe('fileErrorDetail', () => {
  it.each(Object.values(Locale))('names sheets and millimetres in %s', (locale) => {
    const { limitUnits } = getDictionary(locale).chat.fileCard;
    for (const what of ['sheets', 'millimetres'] as const) {
      const params = { limit: 20, got: 33, what };
      const sentence = fileErrorDetail('LIMIT_EXCEEDED', params, 'g1', translate(locale), locale);
      expect(limitUnits[what], what).toBeTruthy();
      expect(sentence.split(limitUnits[what]).length, sentence).toBe(3);
    }
  });

  it('names the limit and what the file had, with its unit', () => {
    expect(
      fileErrorDetail('LIMIT_EXCEEDED', { limit: 'pages', max: 300, got: 1500 }, 'g1', t, 'en'),
    ).toBe('Over the limit: 1,500 pages. The limit is 300 pages.');
    expect(
      fileErrorDetail(
        'LIMIT_EXCEEDED',
        { limit: 'inputBytes', max: 10_485_760, got: 20_971_520 },
        'g1',
        t,
        'en',
      ),
    ).toBe('Over the limit: 20 MB. The limit is 10 MB.');
  });

  it.each([
    [{ limit: 60, got: 74, check: 'nodes' }, 'Over the limit: 74 items. The limit is 60 items.'],
    [
      { limit: 80, got: 95, check: 'label_chars' },
      'Over the limit: 95 characters. The limit is 80 characters.',
    ],
    [
      { limit: 1_048_576, got: 2_097_152, check: 'data_bytes' },
      'Over the limit: 2 MB. The limit is 1 MB.',
    ],
    [{ limit: 'pictures', max: 20, got: 31 }, 'Over the limit: 31 items. The limit is 20 items.'],
    [
      { limit: 'trimEndSec', max: 60, got: 90 },
      'Over the limit: 90 seconds. The limit is 60 seconds.',
    ],
    [
      { limit: 'videoHeight', max: 720, got: 1080 },
      'Over the limit: 1,080 pixels. The limit is 720 pixels.',
    ],
  ])('gives every limit its unit: %j', (params, text) => {
    expect(fileErrorDetail('LIMIT_EXCEEDED', params, 'g1', t, 'en')).toBe(text);
  });

  it('says how small the file can get when the asked size is out of reach', () => {
    const text = 'The file cannot be made that small. The smallest I can make is 2 MB.';
    const sizes: FileErrorParams[] = [
      { limit: 1_048_576, got: 2_097_152 },
      { minBytes: 2_097_152 },
    ];
    for (const params of sizes) {
      expect(fileErrorDetail('TARGET_SIZE_UNREACHABLE', params, 'g1', t, 'en')).toBe(text);
    }
    expect(fileErrorDetail('TARGET_SIZE_UNREACHABLE', { format: 'wav' }, 'g1', t, 'en')).toBe(
      english.errors.TARGET_SIZE_UNREACHABLE,
    );
  });

  it('never prints the name of a limit as if it were its number', () => {
    expect(fileErrorDetail('LIMIT_EXCEEDED', { limit: 'pages' }, 'g1', t)).toBe(
      english.errors.LIMIT_EXCEEDED,
    );
  });

  it('gives the exact reason before the general sentence', () => {
    expect(fileErrorDetail('SOURCE_CORRUPT', { reason: 'encrypted' }, 'g1', t)).toBe(
      english.reasons.encrypted,
    );
    expect(
      fileErrorDetail('PASSWORD_REQUIRED', { reason: 'NEW_PASSWORD_UNSUPPORTED' }, 'g1', t),
    ).toBe(getDictionary(Locale.EN).archive.results.NEW_PASSWORD_UNSUPPORTED);
  });

  it('says a format the user stopped was stopped, not that it took too long, in every language', () => {
    for (const locale of Object.values(Locale)) {
      const own = translate(locale);
      const stopped = getDictionary(locale).chat.fileCard.reasons.stopped;

      expect(stopped).not.toBe('');
      expect(fileErrorDetail('TIMEOUT', { reason: 'stopped' }, 'g1', own, locale)).toBe(stopped);
    }
    expect(fileErrorDetail('TIMEOUT', {}, 'g1', t)).toBe(english.errors.TIMEOUT);
  });

  it('falls back to the code when the reason is new or a value is missing', () => {
    expect(fileErrorDetail('VERIFY_FAILED', { reason: 'something_new' }, 'g1', t)).toBe(
      english.errors.VERIFY_FAILED,
    );
    // `value_too_long` needs {row}, {field} and {max}: a sentence with holes is worse than a general one.
    expect(fileErrorDetail('LIMIT_EXCEEDED', { reason: 'value_too_long', row: 3 }, 'g1', t)).toBe(
      english.errors.LIMIT_EXCEEDED,
    );
  });

  it('tells a mail-merge field from a PDF form field, which share a reason code', () => {
    const merge = { reason: 'unknown_field', fields: 'Nam', columns: 'Name, City' };
    expect(fileErrorDetail('UNSUPPORTED_SOURCE', merge, 'g1', t)).toContain('Columns: Name, City');
    expect(fileErrorDetail('UNSUPPORTED_SOURCE', { reason: 'unknown_field' }, 'g1', t)).toBe(
      english.reasons.unknown_field,
    );
  });

  it('says how much of the daily allowance is used', () => {
    for (const code of ['PLAN_LIMIT', 'FILE_ALLOWANCE_EXHAUSTED']) {
      expect(fileErrorDetail(code, { used: 5, limit: 5 }, 'g1', t)).toBe(
        'You have used all your file slots for today (5 of 5).',
      );
      expect(fileErrorDetail(code, null, 'g1', t)).toBe(fileFailureText(code, t));
    }
  });

  it('says why a plan refuses when it is not the daily number', () => {
    expect(fileErrorDetail('PLAN_LIMIT', { reason: 'files_not_allowed' }, 'g1', t)).toBe(
      english.reasons.filesNotAllowed,
    );
    expect(
      fileErrorDetail('PLAN_LIMIT', { reason: 'FEATURE_DISABLED', used: 0, limit: 0 }, 'g1', t),
    ).toBe('Your plan does not include this kind of file work.');
    // auth-service counts failed jobs by the hour: no daily slot was used, and none is missing.
    const failures = { reason: 'FEATURE_TRIAL_EXHAUSTED', used: 30, limit: 30, window: 'HOUR' };
    expect(fileErrorDetail('PLAN_LIMIT', failures, 'g1', t)).toBe(
      'Too many of your file tasks failed in the last hour (30). Wait a while, then try again.',
    );
  });

  it('gives an unknown code a sentence with a reference, never the raw code', () => {
    expect(fileErrorDetail('__proto__', null, 'g1', t)).toBe('Something went wrong. Reference: g1');
  });
});

describe('file card helpers', () => {
  it('retries a passing fault and not a refusal', () => {
    expect(isRetryableFileError('TIMEOUT')).toBe(true);
    expect(isRetryableFileError(null)).toBe(true);
    expect(isRetryableFileError('REFUSED_UNSAFE')).toBe(false);
    expect(isRetryableFileError('FILE_RETRY_LIMIT')).toBe(false);
  });

  it('removes bidi controls and localizes sizes', () => {
    expect(displayFileName('a\u202Efdp.exe\u2069')).toBe('afdp.exe');
    expect(formatFileSizeForLocale(512, 'en')).toBe('512 byte');
    expect(formatFileSizeForLocale(1_572_864, 'de')).toBe('1,5 MB');
  });
});
