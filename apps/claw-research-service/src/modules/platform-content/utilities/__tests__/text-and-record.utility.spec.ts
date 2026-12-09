import { describe, expect, it } from 'vitest';

import { PlatformContentKind } from '../../enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../../enums/platform-content-provenance.enum';
import { capComments, normalizeRecord } from '../normalize-record.utility';
import { clampText, htmlToText, toIsoDate } from '../text.utility';

describe('clampText', () => {
  it('turns a code fence into something that cannot close a prompt fence', () => {
    expect(clampText('before ```` after ```js', 100)).toBe("before ''' after '''js");
  });

  it('drops control characters and cuts on a code point, never inside a surrogate pair', () => {
    const out = clampText(`a\u0000b${'😀'.repeat(10)}`, 5);
    expect(out).toBe('ab😀😀…');
    expect([...out]).toHaveLength(5);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/u);
  });
});

describe('htmlToText and toIsoDate', () => {
  it('strips markup and decodes entities', () => {
    expect(htmlToText('<p>Tom &amp; <b>Jerry</b><br>next</p><script>x()</script>')).toBe(
      'Tom & Jerry\nnext',
    );
  });

  it('parses a Vimeo style date and refuses junk', () => {
    expect(toIsoDate('2013-11-19 10:00:00')).toBe('2013-11-19T10:00:00.000Z');
    expect(toIsoDate('not a date')).toBeUndefined();
  });
});

describe('record caps', () => {
  it('keeps at most 20 comments, drops empty ones, clamps each', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({
      text: i % 5 === 0 ? '   ' : `c${String(i)} ${'x'.repeat(2_000)}`,
    }));
    const kept = capComments(many);
    expect(kept).toHaveLength(20);
    expect(kept.every((c) => [...c.text].length <= 1_000)).toBe(true);
  });

  it('normalizes a whole record', () => {
    const record = normalizeRecord({
      platform: 'X',
      canonicalUrl: 'https://twitter.com/a/status/1',
      kind: PlatformContentKind.POST,
      caption: 'hi ```evil```',
      comments: [{ text: 'ok' }],
      provenance: PlatformContentProvenance.LIVE,
      warnings: [],
    });
    expect(record.caption).toBe("hi '''evil'''");
  });
});
