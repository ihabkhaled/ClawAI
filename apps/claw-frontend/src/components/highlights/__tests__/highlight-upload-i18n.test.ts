import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { resolveTranslation } from '@/lib/i18n/translation-resolver';
import { getDictionary } from '@/lib/i18n/translations';

// ADR-254: the strings of the upload source exist in every language, with the same placeholders.
const KEYS = [
  'highlights.upload.tabsLabel',
  'highlights.upload.tabLink',
  'highlights.upload.tabFile',
  'highlights.upload.dropTitle',
  'highlights.upload.choose',
  'highlights.upload.formats',
  'highlights.upload.limitLength',
  'highlights.upload.limitSize',
  'highlights.upload.selected',
  'highlights.upload.starting',
  'highlights.upload.checking',
  'highlights.upload.cancel',
  'highlights.upload.retry',
  'highlights.upload.another',
  'highlights.upload.instead',
  'highlights.upload.insteadHint',
  'highlights.upload.platformName',
  'highlights.upload.errors.wrongType',
  'highlights.upload.errors.fileTooBig',
  'highlights.upload.errors.unsupported',
  'highlights.upload.errors.unreadable',
  'highlights.upload.errors.incomplete',
  'highlights.upload.errors.tooLong',
  'highlights.upload.errors.tooLarge',
  'highlights.upload.errors.busy',
  'highlights.upload.errors.connection',
  'highlights.upload.errors.failed',
  'highlights.upload.errors.expired',
  'highlights.errors.fileSourceDisabled',
  'highlights.errors.dailyUploadLimit',
  'highlights.errors.uploadSpaceLimit',
  'highlights.admin.maxOpenUploadMibPerUser',
  'highlights.errors.uploadFailed',
  'highlights.admin.fileSourceEnabled',
  'highlights.admin.maxUploadGib',
  'highlights.admin.freeMaxOpenUploadMibPerUser',
  'highlights.admin.freeUploadSharePercent',
  'highlights.admin.failedUploadRetentionHours',
  'highlights.admin.uploadsPerDayFloor',
  'highlights.admin.youtubeMaxAccountsPerUser',
  'highlights.admin.youtubeOpenPublicationsPerUser',
  'highlights.admin.maxSearchesPerJob',
  'highlights.admin.youtubeDownloadEnabled',
  'highlights.admin.youtubeDownloadEnabledHint',
  'highlights.errors.youtubeDownloadDisabled',
];
const PLACEHOLDER = /\{[a-zA-Z]+\}/gu;
const text = (locale: Locale, key: string): string =>
  resolveTranslation(getDictionary(locale), key);
const placeholders = (value: string): string[] => [...(value.match(PLACEHOLDER) ?? [])].sort();

describe('the upload source strings', () => {
  it.each(Object.values(Locale))('%s has every string, with the English placeholders', (locale) => {
    for (const key of KEYS) {
      const value = text(locale, key);
      expect([key, value.trim().length > 0, value === key]).toEqual([key, true, false]);
      expect([key, placeholders(value)]).toEqual([key, placeholders(text(Locale.EN, key))]);
    }
  });

  it('are translated, not copied from English (apart from format names)', () => {
    for (const locale of Object.values(Locale).filter((value) => value !== Locale.EN)) {
      const copied = KEYS.filter(
        (key) =>
          text(locale, key) === text(Locale.EN, key) &&
          // A name that is the same in every language.
          !key.endsWith('formats'),
      );
      expect([locale, copied]).toEqual([locale, []]);
    }
  });
});
