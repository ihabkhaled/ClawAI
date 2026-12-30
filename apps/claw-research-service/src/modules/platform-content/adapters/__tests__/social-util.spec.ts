import { describe, expect, it } from 'vitest';

import { parseOgTags } from '../social-og.util';
import { decodeEntities } from '../../../../common/utilities/html-entities.utility';
import { fragmentToText, withCounts } from '../social-text.util';

describe('social og util', () => {
  it('reads og and twitter tags in any attribute order, decodes entities, first tag wins', () => {
    const og = parseOgTags(
      `<meta content='A &amp; B &#x2022; C' property='og:title'><meta property="og:title" content="second">
       <meta name="twitter:description" content="tw desc"><TITLE>Page</TITLE>`,
    );
    expect(og).toMatchObject({ title: 'A & B • C', description: 'tw desc', pageTitle: 'Page' });
  });

  it('ignores tags beyond the size cap', () => {
    const html = `${'x'.repeat(100)}<meta property="og:title" content="late">`;
    expect(parseOgTags(html, 50)).toEqual({});
  });

  it('returns nothing for a page with no meta', () => {
    expect(parseOgTags('<html><body>hi</body></html>')).toEqual({});
  });
});

describe('social text util', () => {
  it('decodes once: an escaped entity is not decoded twice', () => {
    expect(decodeEntities('&amp;lt;b&amp;gt; &#65; &#xD800; &unknown;')).toBe(
      '&lt;b&gt; A &#xD800; &unknown;',
    );
  });

  it('turns an html fragment into lines without markup or script', () => {
    expect(
      fragmentToText('<p>One<br>two</p><script>alert(1)</script><p>Three &amp; four</p>'),
    ).toBe('One\ntwo\nThree & four');
  });

  it('adds one counts line only when there is something to say', () => {
    expect(withCounts('hi', [undefined])).toBe('hi');
    expect(withCounts(undefined, ['3 likes'])).toBe('[Public counts: 3 likes]');
    expect(withCounts('hi', ['3 likes', '1 reply'])).toBe(
      'hi\n\n[Public counts: 3 likes, 1 reply]',
    );
  });
});
