import { readFileSync } from 'node:fs';
import path from 'node:path';

import { MediaLinkFailureCode } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { NarrationKind } from '@/enums/narration-kind.enum';
import { PlatformContentBlockedReason } from '@/enums/platform-content-blocked-reason.enum';
import { PlatformContentProvenance } from '@/enums/platform-content-provenance.enum';
import { TextDirection } from '@/enums/text-direction.enum';
import { getTranslation } from '@/lib/i18n/translations';
import type { NarrationParams } from '@/types/narration.types';
import { describeNarrationEntry } from '@/utilities/narration.utility';
import { resolvePlainTextDirection } from '@/utilities/text-direction.utility';

const line = (kind: NarrationKind, params: NarrationParams, locale: Locale = Locale.EN): string =>
  describeNarrationEntry(
    { id: '1', kind, params, at: '2026-12-11T00:00:00.000Z' },
    (key, values) => getTranslation(locale, key, values),
    locale,
  );

/** The params chat-service sends for a platform page it could not read (media-link.manager.ts). */
const blocked = (blockedReason: string, code = MediaLinkFailureCode.BLOCKED_BY_PLATFORM) => ({
  code,
  host: 'reddit.com',
  blockedReason,
});

const read = (provenance: string) => ({ title: 'Launch day', platform: 'reddit.com', provenance });

const RAW_LEAK = /narration\.|\{|undefined/u;

function chatServiceEnumValues(file: string): string[] {
  const source = readFileSync(
    path.resolve(process.cwd(), '../claw-chat-service/src/common/enums', file),
    'utf8',
  );
  return [...source.matchAll(/= '([a-z-]+)'/gu)].map((match) => match[1] ?? '');
}

describe('platform page narration: why a link could not be read (ADR-275)', () => {
  it('knows every reason and source chat-service can send', () => {
    expect(Object.values(PlatformContentBlockedReason)).toEqual(
      chatServiceEnumValues('platform-content-blocked-reason.enum.ts'),
    );
    expect(Object.values(PlatformContentProvenance)).toEqual(
      chatServiceEnumValues('platform-content-provenance.enum.ts'),
    );
  });

  it.each([
    [PlatformContentBlockedReason.LOGIN_WALL, 'logged in'],
    [PlatformContentBlockedReason.CAPTCHA, 'human'],
    [PlatformContentBlockedReason.RATE_LIMITED, 'Try again later'],
    [PlatformContentBlockedReason.FORBIDDEN, 'refused access'],
    [PlatformContentBlockedReason.JS_ONLY, 'full browser'],
    [PlatformContentBlockedReason.NOT_FOUND, 'does not exist'],
    [PlatformContentBlockedReason.UNSUPPORTED, 'not supported'],
    [PlatformContentBlockedReason.UNAVAILABLE, 'not available right now'],
    [PlatformContentBlockedReason.SCAN_REFUSED, 'safety check'],
  ])('says why in plain words for %s', (reason, words) => {
    const text = line(NarrationKind.MEDIA_LINK_FAILED, blocked(reason));

    expect(text).toMatch(/^Could not read the link from reddit\.com: /u);
    expect(text).toContain(words);
    expect(text).not.toMatch(RAW_LEAK);
  });

  it.each(Object.values(Locale))('has its own sentence for every reason in %s', (locale) => {
    const lines = Object.values(PlatformContentBlockedReason).map((reason) =>
      line(NarrationKind.MEDIA_LINK_FAILED, blocked(reason), locale),
    );

    expect(new Set(lines).size).toBe(lines.length);
    for (const [index, text] of lines.entries()) {
      expect(text).toContain('reddit.com');
      expect(text).not.toMatch(RAW_LEAK);
      expect(text).not.toMatch(/login-wall|rate-limited|js-only|not-found|scan-refused/u);
      if (locale !== Locale.EN) {
        const reason = Object.values(PlatformContentBlockedReason).at(index) ?? '';
        expect(text).not.toBe(line(NarrationKind.MEDIA_LINK_FAILED, blocked(reason)));
      }
    }
  });

  it.each(['brand-new-reason', '', 'constructor', '__proto__', 'LOGIN_WALL'])(
    'falls back to the failure code for the unknown reason "%s"',
    (reason) => {
      const text = line(NarrationKind.MEDIA_LINK_FAILED, blocked(reason));

      expect(text).toBe(
        line(NarrationKind.MEDIA_LINK_FAILED, {
          code: MediaLinkFailureCode.BLOCKED_BY_PLATFORM,
          host: 'reddit.com',
        }),
      );
      expect(text).toContain('the platform blocked it');
    },
  );

  it('keeps the old sentence when no reason is sent', () => {
    expect(
      line(NarrationKind.MEDIA_LINK_FAILED, { code: MediaLinkFailureCode.TIMEOUT, host: 'x.test' }),
    ).toBe('Could not read the link from x.test: it took too long');
  });

  it('still reads as a sentence when the code and the host are missing', () => {
    const text = line(NarrationKind.MEDIA_LINK_FAILED, {
      blockedReason: PlatformContentBlockedReason.CAPTCHA,
    });
    const bare = line(NarrationKind.MEDIA_LINK_FAILED, {});

    expect(text).toContain('human');
    expect(text).not.toMatch(RAW_LEAK);
    expect(bare).toContain('not available right now');
    expect(bare).not.toMatch(RAW_LEAK);
  });
});

describe('platform page narration: where the content came from (ADR-275)', () => {
  const plain = { title: 'Launch day', platform: 'reddit.com' };

  it('says an archived copy was read, and that it may be old', () => {
    const text = line(NarrationKind.MEDIA_LINK_READ, read(PlatformContentProvenance.ARCHIVED));

    expect(text).toContain('Launch day');
    expect(text).toContain('reddit.com');
    expect(text).toContain('archived copy');
    expect(text).toContain('out of date');
  });

  it('says only a search preview was used, not the page', () => {
    const text = line(NarrationKind.MEDIA_LINK_READ, read(PlatformContentProvenance.SNIPPET));

    expect(text).toContain('Launch day');
    expect(text).toContain('reddit.com');
    expect(text).toContain('only a short preview from a web search');
  });

  it.each(Object.values(Locale))('translates both sources in %s', (locale) => {
    const usual = line(NarrationKind.MEDIA_LINK_READ, plain, locale);
    const archived = line(
      NarrationKind.MEDIA_LINK_READ,
      read(PlatformContentProvenance.ARCHIVED),
      locale,
    );
    const snippet = line(
      NarrationKind.MEDIA_LINK_READ,
      read(PlatformContentProvenance.SNIPPET),
      locale,
    );

    expect(new Set([usual, archived, snippet]).size).toBe(3);
    for (const text of [archived, snippet]) {
      expect(text).toContain('Launch day');
      expect(text).toContain('reddit.com');
      expect(text).not.toMatch(RAW_LEAK);
    }
    if (locale !== Locale.EN) {
      expect(archived).not.toBe(
        line(NarrationKind.MEDIA_LINK_READ, read(PlatformContentProvenance.ARCHIVED)),
      );
      expect(snippet).not.toBe(
        line(NarrationKind.MEDIA_LINK_READ, read(PlatformContentProvenance.SNIPPET)),
      );
    }
  });

  it.each([PlatformContentProvenance.LIVE, 'brand-new-source', '', 'constructor'])(
    'shows the plain line for the source "%s"',
    (provenance) => {
      expect(line(NarrationKind.MEDIA_LINK_READ, read(provenance))).toBe(
        'Read “Launch day” on reddit.com',
      );
    },
  );

  it('shows the plain line when no source is sent', () => {
    expect(line(NarrationKind.MEDIA_LINK_READ, plain)).toBe('Read “Launch day” on reddit.com');
  });

  it('never prints a missing title or platform as a placeholder', () => {
    for (const provenance of Object.values(PlatformContentProvenance)) {
      expect(line(NarrationKind.MEDIA_LINK_READ, { provenance })).not.toMatch(RAW_LEAK);
    }
  });
});

describe('platform page narration reads right to left', () => {
  // The title and host are Latin: the sentence must still open in the reader's script (RTL-safe).
  it.each([Locale.AR, Locale.FA])('keeps every new line right to left in %s', (locale) => {
    const title = 'A very long English title about the launch of a brand new product line';
    const lines = [
      ...Object.values(PlatformContentBlockedReason).map((reason) =>
        line(NarrationKind.MEDIA_LINK_FAILED, blocked(reason), locale),
      ),
      line(
        NarrationKind.MEDIA_LINK_READ,
        { ...read(PlatformContentProvenance.ARCHIVED), title },
        locale,
      ),
      line(
        NarrationKind.MEDIA_LINK_READ,
        { ...read(PlatformContentProvenance.SNIPPET), title },
        locale,
      ),
    ];

    for (const text of lines) {
      expect(resolvePlainTextDirection(text)).toBe(TextDirection.RTL);
    }
  });
});
