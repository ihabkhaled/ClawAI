import { describe, expect, it } from 'vitest';

import { stripFragmentTags } from '../html-fragment.util';
import { fragmentToText } from '../social-text.util';
import { LEMMY_POST_LIVE } from './lemmy-live.fixture';

/** The pattern-per-pass version this one replaced, kept as the reference for well-formed input. */
function reference(html: string): string {
  return html
    .replaceAll(/<(script|style)[\s\S]*?<\/\1>/giu, ' ')
    .replaceAll(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/giu, '\n')
    .replaceAll(/<[^>]*>/gu, ' ');
}

const SAMPLES = [
  '<p>One<br>two</p><script>alert(1)</script><p>Three &amp; four</p>',
  '<p>Hello <a href="https://x.example/a?b=1&amp;c=2" rel="nofollow">link</a></p><p>Second</p>',
  '<div>a</div><div>b<br/>c<br />d<BR>e</div><ul><li>x</li><li>y</li></ul>',
  '<STYLE>p{color:red}</STYLE>text<Script type="x">var a="</p>";</SCRIPT>after',
  'plain text with a < b and c > d',
  'a < b <i>bold</i> and 3 < 4',
  '<span class="invisible">https://</span><span>mastodon.social/x</span>',
  '',
  '<p>unclosed <script>never closed',
  '<img src=x onerror=alert(1)>visible',
];

describe('stripFragmentTags', () => {
  it.each(SAMPLES)('gives the same text as the old version on %j', (sample) => {
    const expected = reference(sample).replaceAll(/\s+/gu, ' ').trim();
    expect(stripFragmentTags(sample).replaceAll(/\s+/gu, ' ').trim()).toBe(expected);
    expect(stripFragmentTags(sample)).toBe(reference(sample));
  });

  it('keeps the output of the recorded Lemmy post body and of a Mastodon status unchanged', () => {
    const body = String(
      (JSON.parse(LEMMY_POST_LIVE) as { post_view: { post: { body: string } } }).post_view.post
        .body,
    );
    expect(stripFragmentTags(body)).toBe(reference(body));
    const status =
      '<p>Sault Ste. Marie is set to make more low-carbon steel.</p><p><a href="https://x.example/g" rel="nofollow noopener">link</a></p>';
    expect(fragmentToText(status)).toBe(
      'Sault Ste. Marie is set to make more low-carbon steel.\nlink',
    );
  });

  it('never leaves a tag, a script body or a style body behind', () => {
    const text = stripFragmentTags('<b>x</b><script>alert(1)</script><style>a{}</style><i>y</i>');
    expect(text).not.toMatch(/[<>]|alert|a\{/u);
  });

  it.each([
    ['a run of <', '<'.repeat(400_000)],
    ['a run of <p', '<p'.repeat(200_000)],
    ['unclosed <script openers', '<script>'.repeat(60_000)],
    ['unclosed <style openers then a late closer', `${'<style>'.repeat(60_000)}</script>`],
    ['openers of both kinds, no closer', '<script><style>'.repeat(30_000)],
    ['<br with endless spaces', `<br${' '.repeat(400_000)}`],
    ['many <br spaces without >', '<br      '.repeat(40_000)],
    ['a < b > c repeated', 'a < b > c '.repeat(40_000)],
    ['nested angle brackets', `${'<a '.repeat(100_000)}>`],
  ])('is linear on %s (400 KB)', (_name, input) => {
    const started = Date.now();
    const out = stripFragmentTags(input);
    expect(Date.now() - started).toBeLessThan(500);
    expect(out.length).toBeLessThanOrEqual(input.length + 1);
  });

  it('fragmentToText stays bounded on a hostile 400 KB field', () => {
    const started = Date.now();
    fragmentToText(`<p ${'<'.repeat(400_000)}`);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
