import { MediaLinkFailureCode } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { MediaTranscriptRefusal } from '@/enums/media-transcript-refusal.enum';
import { MediaWatchRefusal } from '@/enums/media-watch-refusal.enum';
import { NarrationKind } from '@/enums/narration-kind.enum';
import { NARRATION_TRANSLATIONS } from '@/lib/i18n/locales/narration-translations';
import type { TranslateFunction } from '@/types/i18n.types';
import { describeNarrationEntry, getStoredNarration } from '@/utilities/narration.utility';

function translator(locale: Locale): TranslateFunction {
  const dictionary = new Map(Object.entries(NARRATION_TRANSLATIONS[locale]));
  return (key: string, params?: Record<string, string | number>) =>
    Object.entries(params ?? {}).reduce(
      (line, [name, value]) => line.replaceAll(`{${name}}`, String(value)),
      String(dictionary.get(key.replace('narration.', '')) ?? key),
    );
}

const line = (
  kind: NarrationKind,
  params: Record<string, string | number>,
  locale: Locale = Locale.EN,
): string =>
  describeNarrationEntry(
    { id: '1', kind, params, at: '2026-12-04T00:00:00.000Z' },
    translator(locale),
    locale,
  );

describe('linked video narration (ADR-271)', () => {
  it('names the video in each step', () => {
    const params = { title: 'Launch day', platform: 'youtube' };

    expect(line(NarrationKind.MEDIA_LINK_READ, params)).toBe('Read “Launch day” on youtube');
    expect(line(NarrationKind.MEDIA_LINK_DOWNLOADING, params)).toContain('Launch day');
    expect(line(NarrationKind.MEDIA_LINK_TRANSCRIBING, params)).toContain('Launch day');
  });

  it.each(Object.values(Locale))('says a picture is being fetched in %s', (locale) => {
    const text = line(NarrationKind.MEDIA_LINK_DOWNLOADING, { title: 'T', media: 'image' }, locale);

    expect(text).toContain('T');
    expect(text).not.toBe(line(NarrationKind.MEDIA_LINK_DOWNLOADING, { title: 'T' }, locale));
    expect(text).not.toMatch(/narration\.|\{/u);
  });

  it('suggests uploading the file when the platform blocked it', () => {
    const text = line(NarrationKind.MEDIA_LINK_FAILED, {
      code: MediaLinkFailureCode.BLOCKED_BY_PLATFORM,
      host: 'youtube.com',
    });

    expect(text).toContain('youtube.com');
    expect(text).toContain('Upload the file instead');
    expect(text).not.toContain('BLOCKED_BY_PLATFORM');
  });

  it.each(Object.values(Locale))('translates every failure and refusal in %s', (locale) => {
    const lines = [
      ...Object.values(MediaLinkFailureCode).map((code) =>
        line(NarrationKind.MEDIA_LINK_FAILED, { code, host: 'x.test' }, locale),
      ),
      ...Object.values(MediaTranscriptRefusal).map((reason) =>
        line(NarrationKind.MEDIA_LINK_NO_TRANSCRIPT, { reason, title: 'T' }, locale),
      ),
      ...Object.values(MediaWatchRefusal).map((reason) =>
        line(NarrationKind.MEDIA_LINK_SKIPPED, { reason, title: 'T' }, locale),
      ),
    ];

    for (const text of lines) {
      expect(text).not.toMatch(/narration\.|\{|[A-Z]{3,}_[A-Z]/u);
    }
    expect(new Set(lines).size).toBe(lines.length);
  });

  it.each(Object.values(Locale))('says only the captions failed in %s', (locale) => {
    const params = { code: MediaLinkFailureCode.TIMEOUT, host: 'x.test' };
    const text = line(NarrationKind.MEDIA_LINK_FAILED, { ...params, captionsUnread: 1 }, locale);

    expect(text).toContain('x.test');
    expect(text).not.toBe(line(NarrationKind.MEDIA_LINK_FAILED, params, locale));
    expect(text).not.toMatch(/narration\.|\{|TIMEOUT/u);
    if (locale !== Locale.EN) {
      expect(text).not.toBe(
        line(NarrationKind.MEDIA_LINK_FAILED, { ...params, captionsUnread: 1 }, Locale.EN),
      );
    }
  });

  it('shows a plain reason for a code a newer server sends', () => {
    expect(line(NarrationKind.MEDIA_LINK_FAILED, { code: 'NEW_CODE', host: 'x.test' })).toContain(
      'not available right now',
    );
  });

  it('keeps the steps in a stored work log', () => {
    const narration = [
      { id: 'a', kind: NarrationKind.MEDIA_LINK_SKIPPED, params: { reason: 'PLAN_DISABLED' } },
    ];

    expect(getStoredNarration({ narration })).toHaveLength(1);
  });
});
