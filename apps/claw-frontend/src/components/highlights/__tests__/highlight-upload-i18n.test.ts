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
  'highlights.upload.preflight',
  'highlights.upload.uploading',
  'highlights.upload.paused',
  'highlights.upload.waiting',
  'highlights.upload.needsFile',
  'highlights.upload.unfinished',
  'highlights.upload.ready',
  'highlights.upload.failed',
  'highlights.upload.pause',
  'highlights.upload.resume',
  'highlights.upload.stop',
  'highlights.upload.dispose',
  'highlights.upload.keep',
  'highlights.upload.stopTitle',
  'highlights.upload.stopBody',
  'highlights.upload.disposeTitle',
  'highlights.upload.disposeBody',
  'highlights.upload.keptUntil',
  'highlights.upload.lengthUnchecked',
  'highlights.upload.chooseSame',
  'highlights.upload.continue',
  'highlights.upload.later',
  'highlights.upload.discard',
  'highlights.upload.promptTitle',
  'highlights.upload.promptDone',
  'highlights.upload.promptBody',
  'highlights.upload.startAgain',
  'highlights.upload.widgetLabel',
  'highlights.upload.open',
  'highlights.upload.move',
  'highlights.upload.minimize',
  'highlights.upload.expand',
  'highlights.upload.duration.minutes',
  'highlights.upload.duration.hours',
  'highlights.upload.duration.hoursMinutes',
  'highlights.upload.errors.tooLongExact',
  'highlights.upload.errors.tooTall',
  'highlights.upload.errors.tooManyPixels',
  'highlights.upload.errors.fileGone',
  'highlights.upload.errors.serverGone',
  'highlights.upload.errors.wrongFile',
  'highlights.upload.errors.otherTab',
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
  'highlights.admin.partialUploadRetentionHours',
  'highlights.admin.freeMaxOpenUploadMibPerUser',
  'highlights.admin.freeUploadSharePercent',
  'highlights.admin.failedUploadRetentionHours',
  'highlights.admin.uploadsPerDayFloor',
  'highlights.admin.youtubeMaxAccountsPerUser',
  'highlights.admin.youtubeOpenPublicationsPerUser',
  'highlights.admin.maxSearchesPerJob',
  'highlights.admin.candidatesPerClip',
  'highlights.admin.maxCandidates',
  'highlights.admin.youtubeDownloadEnabled',
  'highlights.admin.youtubeDownloadEnabledHint',
  'highlights.errors.youtubeDownloadDisabled',
  'highlights.errors.modelQuorum',
  'highlights.errors.modelUnavailable',
  'highlights.errors.modelReplyInvalid',
  'highlights.errors.modelReplyCutOff',
  'highlights.errors.unpaidLimitReached',
  'highlights.errors.transcriptionFailed',
  'highlights.errors.renderFailed',
  'highlights.errors.tooManyGaps',
  'highlights.errors.stageFailed',
  'highlights.errors.jobTimeout',
  'highlights.errors.diskUnavailable',
  'highlights.job.failureSideUser',
  'highlights.job.failureSideSystem',
  'highlights.job.failureReasonsTitle',
  'highlights.job.failureReasonLine',
  'highlights.admin.unpaidDailyLimitMicroUsd',
  'highlights.admin.columnFailure',
  'highlights.admin.failureSideUser',
  'highlights.admin.failureSideSystem',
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
