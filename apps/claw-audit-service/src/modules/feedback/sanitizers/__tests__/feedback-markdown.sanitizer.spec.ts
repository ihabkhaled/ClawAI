import { FEEDBACK_MAX_CONTENT_LENGTH } from '@claw/shared-constants';

import {
  sanitizeFeedbackMarkdown,
  sanitizeFeedbackPlainText,
  toSearchText,
} from '../feedback-markdown.sanitizer';
import { sampleTexts } from '../../utilities/__tests__/text-samples.helper';

// Feedback content is hostile input. These are the payloads an attacker would
// actually try, including the encoded and nested forms that defeat naive
// tag-stripping. The invariant every one of them is checked against: after
// sanitisation the stored text contains no `<`, so it contains no HTML element,
// and no link target carries an executable scheme.

const XSS_PAYLOADS: readonly string[] = [
  '<script>alert(1)</script>',
  '<SCRIPT>alert(1)</SCRIPT>',
  '<img src=x onerror=alert(1)>',
  '<img src="x" onerror="alert(1)">',
  '<svg onload=alert(1)></svg>',
  '<svg><script>alert(1)</script></svg>',
  '<iframe src="https://evil.test"></iframe>',
  '<object data="data:text/html;base64,PHNjcmlwdD4="></object>',
  '<embed src="https://evil.test/x.swf">',
  '<body onload=alert(1)>',
  '<style>@import "https://evil.test/x.css";</style>',
  '<link rel="stylesheet" href="https://evil.test/x.css">',
  '<meta http-equiv="refresh" content="0;url=https://evil.test">',
  '<form action="https://evil.test"><input name="a"></form>',
  '<a href="javascript:alert(1)">x</a>',
  '<div onclick="alert(1)">x</div>',
  '<!-- <script>alert(1)</script> -->',
  '<<div>>text',
  // Nesting: removing the inner match splices the outer into a fresh tag.
  '<scr<!-- -->ipt>alert(1)</scr<!-- -->ipt>',
  '<scr<script>ipt>alert(1)',
  '<<script>script>alert(1)',
  '<script␀>alert(1)</script>',
  '<textarea></textarea><script>alert(1)</script>',
  '<math><mtext><script>alert(1)</script></mtext></math>',
];

const DANGEROUS_LINKS: readonly string[] = [
  '[x](javascript:alert(1))',
  '[x](JaVaScRiPt:alert(1))',
  '[x](  javascript:alert(1))',
  '[x](java\tscript:alert(1))',
  '[x](java&#115;cript:alert(1))',
  '[x](java&#x73;cript:alert(1))',
  '[x](java%73cript:alert(1))',
  '[x](%6Aavascript:alert(1))',
  '[x](javascript&colon;alert(1))',
  '[x](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
  '[x](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)',
  '[x](vbscript:msgbox(1))',
  '[x](file:///etc/passwd)',
  '![x](javascript:alert(1))',
  '![x](vbscript:msgbox(1))',
];

describe('feedback markdown sanitizer — XSS and HTML injection', () => {
  it.each(XSS_PAYLOADS)('leaves no HTML element in %s', (payload) => {
    const output = sanitizeFeedbackMarkdown(payload);

    // The single invariant that makes the whole class impossible: escaping is
    // a one-pass character substitution, so no output can contain `<` and
    // therefore no output can contain a tag, whatever the nesting was.
    expect(output).not.toContain('<');
    expect(output.toLowerCase()).not.toContain('<script');
    expect(output.toLowerCase()).not.toContain('<iframe');
    expect(output.toLowerCase()).not.toContain('<svg');
  });

  it('escapes rather than deletes, so the author still sees what they wrote', () => {
    expect(sanitizeFeedbackMarkdown('<script>alert(1)</script>')).toBe(
      '&lt;script>alert(1)&lt;/script>',
    );
  });

  it('escapes ampersands before angle brackets so entities cannot be re-formed', () => {
    // If `<` were escaped first, an author writing `&lt;` would end up with a
    // string that a downstream decoder could turn back into a real `<`.
    expect(sanitizeFeedbackMarkdown('&lt;script&gt;')).toBe('&amp;lt;script&amp;gt;');
  });

  it('cannot be made to emit a tag by any nesting of comments and elements', () => {
    for (const payload of XSS_PAYLOADS) {
      expect(sanitizeFeedbackMarkdown(payload)).not.toMatch(/<[a-zA-Z!/]/u);
    }
  });
});

describe('feedback markdown sanitizer — URL scheme injection', () => {
  it.each(DANGEROUS_LINKS)('strips the link target in %s', (payload) => {
    const output = sanitizeFeedbackMarkdown(payload).toLowerCase();

    expect(output).not.toContain('javascript:');
    expect(output).not.toContain('vbscript:');
    expect(output).not.toContain('data:text/html');
    expect(output).not.toContain('file://');
    // The visible text survives; only the target is discarded.
    expect(output).not.toMatch(/\]\(/u);
  });

  it('keeps a link whose scheme is explicitly allowed', () => {
    expect(sanitizeFeedbackMarkdown('[ok](https://example.test)')).toContain(
      '[ok](https://example.test)',
    );
    expect(sanitizeFeedbackMarkdown('[ok](http://example.test)')).toContain(
      '[ok](http://example.test)',
    );
    expect(sanitizeFeedbackMarkdown('[mail](mailto:a@b.test)')).toContain(
      '[mail](mailto:a@b.test)',
    );
  });

  it('keeps a relative link, which carries no scheme at all', () => {
    expect(sanitizeFeedbackMarkdown('[doc](./guide.md)')).toContain('[doc](./guide.md)');
    expect(sanitizeFeedbackMarkdown('[doc](/docs/guide.md)')).toContain('[doc](/docs/guide.md)');
  });
});

describe('feedback markdown sanitizer — control characters and resource limits', () => {
  it('removes NUL and other C0 control characters', () => {
    const withNul = `before${String.fromCharCode(0)}after`;
    const withBell = `a${String.fromCharCode(7)}b`;

    expect(sanitizeFeedbackMarkdown(withNul)).toBe('beforeafter');
    expect(sanitizeFeedbackMarkdown(withBell)).toBe('ab');
  });

  it('keeps newlines and tabs, which are legitimate in Markdown', () => {
    expect(sanitizeFeedbackMarkdown('line\nnext\tcell')).toBe('line\nnext\tcell');
  });

  it('caps the stored content at the shared limit', () => {
    const output = sanitizeFeedbackMarkdown('a'.repeat(FEEDBACK_MAX_CONTENT_LENGTH + 5_000));

    expect(output.length).toBe(FEEDBACK_MAX_CONTENT_LENGTH);
  });

  it('terminates on a self-referential encoding instead of looping', () => {
    const start = Date.now();
    sanitizeFeedbackMarkdown(`[x](${'%25'.repeat(500)}javascript:alert(1))`);

    expect(Date.now() - start).toBeLessThan(2_000);
  });

  it('returns an empty string for empty input', () => {
    expect(sanitizeFeedbackMarkdown('')).toBe('');
  });
});

describe('feedback markdown sanitizer — legitimate formatting survives', () => {
  it.each([
    ['**bold**', '**bold**'],
    ['*italic*', '*italic*'],
    ['- item', '- item'],
    ['1. item', '1. item'],
    ['# Heading', '# Heading'],
    ['## Sub heading', '## Sub heading'],
    ['`inline code`', '`inline code`'],
    ['> quoted', '> quoted'],
    ['plain sentence.', 'plain sentence.'],
  ])('preserves %s', (input, expected) => {
    expect(sanitizeFeedbackMarkdown(input)).toBe(expected);
  });

  it('preserves a fenced code block', () => {
    const block = '```ts\nconst a = 1;\n```';

    expect(sanitizeFeedbackMarkdown(block)).toBe(block);
  });
});

describe('toSearchText', () => {
  it('strips Markdown syntax', () => {
    const text = toSearchText('# Title with **bold** and `code`');

    expect(text).not.toContain('#');
    expect(text).not.toContain('**');
    expect(text).not.toContain('`');
    expect(text).toContain('title with bold and code');
  });

  it('keeps the visible text of a link and drops its target', () => {
    const text = toSearchText('[click here](https://example.test)');

    expect(text).toContain('click here');
    expect(text).not.toContain('example.test');
  });

  it('collapses whitespace and trims', () => {
    expect(toSearchText('  a   \n\n  b  ')).toBe('a b');
  });

  it('drops fenced code blocks so a paste does not swamp the index', () => {
    expect(toSearchText('before\n```\nnoise noise\n```\nafter')).toBe('before after');
  });
});

describe('sanitizeFeedbackPlainText — title and subject are inert too', () => {
  it('escapes markup in a title', () => {
    const output = sanitizeFeedbackPlainText('XSS attempt <script>alert(1)</script>', 200);

    expect(output).not.toContain('<');
    expect(output).toContain('&lt;script');
  });

  it('strips control characters from a title', () => {
    expect(sanitizeFeedbackPlainText(`a${String.fromCharCode(0)}b`, 200)).toBe('ab');
  });

  it('caps at the supplied maximum', () => {
    expect(sanitizeFeedbackPlainText('a'.repeat(500), 160)).toHaveLength(160);
  });

  it('returns empty for empty input', () => {
    expect(sanitizeFeedbackPlainText('', 160)).toBe('');
  });
});

describe('link targets containing parentheses', () => {
  it('consumes the whole target, leaving no stray bracket', () => {
    // `[^)]+` stopped at the first `)`, so this used to render as `click)`.
    expect(sanitizeFeedbackMarkdown('[click](javascript:alert(1))')).toBe('click');
  });

  it('keeps a safe URL that legitimately contains parentheses', () => {
    const input = '[wiki](https://example.test/a_(b))';

    expect(sanitizeFeedbackMarkdown(input)).toBe(input);
  });
});

// CodeQL js/polynomial-redos: links are found by a linear scan, not a regex
// that re-scanned to the first `]` from every `[`.
describe('sanitizeFeedbackMarkdown link scan', () => {
  const BACKSLASH = String.fromCodePoint(92);

  it.each([
    ['see [a](javascript:alert(1)) and [c](/d)', 'see a and [c](/d)'],
    ['![b](https://x.test/i.png)', '![b](https://x.test/i.png)'],
    ['!![x](javascript:1)', '!x'],
    ['[a[b](javascript:x)', 'a[b'],
    ['[open](javascript:x', '[open](javascript:x'],
    ['[n](javascript:f(a)(b))', 'n'],
  ])('collapses %j to %j as before', (input, expected) => {
    expect(sanitizeFeedbackMarkdown(input)).toBe(expected);
  });

  it.each([
    ['"[" then 50,000 "[\\"', `[${`[${BACKSLASH}`.repeat(50_000)}`],
    ['50,000 "[" sharing one "](" and no ")"', `${'['.repeat(50_000)}](${'a'.repeat(50_000)}`],
  ])('stays linear on %s', (_label, input) => {
    const started = performance.now();
    const output = sanitizeFeedbackMarkdown(input);

    expect(performance.now() - started).toBeLessThan(1000);
    expect(output).toBe(input.slice(0, FEEDBACK_MAX_CONTENT_LENGTH));
  });
});

// The steps toSearchText ran before 2026-11-29, kept only to prove the linear ones answer the
// same. The tag step is left out: the generated texts below hold no "<", so it changed nothing
// there; texts with "<" are checked against recorded results instead.
function formerSearchTextWithoutTags(markdown: string): string {
  return markdown
    .replaceAll(/```[\s\S]*?```/g, ' ')
    .replaceAll(/^#{1,6}\s+/gm, '')
    .replaceAll(/(\*\*|__)(.*?)\1/g, '$2')
    .replaceAll(/(\*|_)(.*?)\1/g, '$2')
    .replaceAll(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replaceAll(/`([^`]+)`/g, '$1')
    .replaceAll(/^\s*>\s+/gm, '')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

describe('toSearchText — linear steps, same results', () => {
  it('answers as the former steps on 60,000 generated texts', () => {
    const alphabet = [
      '[',
      ']',
      '(',
      ')',
      '!',
      '`',
      '```',
      '*',
      '**',
      '_',
      '#',
      '# ',
      '> ',
      '>',
      ' ',
      '\n',
      '\r',
      '\t',
      'a',
      'B',
      '&amp;',
      '[a](b)',
      '![i](u)',
    ];
    const texts = sampleTexts(alphabet, 60_000, 24);
    expect(
      texts.filter((text) => toSearchText(text) !== formerSearchTextWithoutTags(text)),
    ).toEqual([]);
  });

  // Recorded from the former function (2026-11-29).
  it.each([
    ['<b>Bold</b> and > not a quote', 'bold and > not a quote'],
    ['> <i>Quoted</i> line', 'quoted line'],
    ['a <br> b <', 'a b <'],
    ['1 < 2 and [x](<y>)', '1 < 2 and x'],
    ['![<img>](a) <<>>', '>'],
  ])('reads %j as %j, as the former function did', (markdown, expected) => {
    expect(toSearchText(markdown)).toBe(expected);
  });

  // Measured 2026-11-29 on the former function at 200,000 characters: blank lines 18 s, "[" 15 s,
  // "![" 16 s, "<" 16 s. A public ticket is anonymous, so each one could hold the thread.
  it.each([
    ['blank lines', `${'\n'.repeat(199_999)}x`],
    ['link openers', '['.repeat(200_000)],
    ['image openers', '!['.repeat(100_000)],
    ['link heads without a target end', '[]('.repeat(66_667)],
    ['open angle brackets', '<'.repeat(200_000)],
  ])('reads 200,000 characters of %s in under 500 ms', (_name, markdown) => {
    const started = performance.now();
    toSearchText(markdown);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it.each([
    ['blank lines', `${'\n'.repeat(19_999)}x`],
    ['link openers', '['.repeat(20_000)],
    ['image openers', '!['.repeat(10_000)],
  ])('sanitizes and indexes a 20,000-character ticket of %s in under 500 ms', (_name, message) => {
    const started = performance.now();
    toSearchText(sanitizeFeedbackMarkdown(message));
    expect(performance.now() - started).toBeLessThan(500);
  });
});

// Found while checking the decode patterns: String.fromCodePoint throws on these, so one
// anonymous ticket was a server error instead of a stored ticket. They decode to U+FFFD now.
describe('numeric entities past U+10FFFF in a link target', () => {
  it.each([
    ['[a](&#x110000;)', '[a](&amp;#x110000;)'],
    ['[a](&#99999999;)', '[a](&amp;#99999999;)'],
    ['[x](java&#x110000;script:alert(1))', 'x'],
  ])('sanitizes %j to %j without throwing', (input, expected) => {
    expect(sanitizeFeedbackMarkdown(input)).toBe(expected);
  });
});
