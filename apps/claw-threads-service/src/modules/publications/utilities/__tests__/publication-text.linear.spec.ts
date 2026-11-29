import {
  elapsedMs,
  parityCases,
} from '../../../../common/utilities/__tests__/linear-text.fixtures';
import { resolveCitationMarkers } from '../citation-marker.utility';
import { dropLinkTargets } from '../drop-link-targets.utility';
import { publicationExcerpt } from '../publication-excerpt.utility';
import { derivePublicationSlug } from '../publication-title.utility';

// What these functions did before the linear rewrite (2026-11-29), as the reference on short texts.
const OLD_LINK = /!?\[([^\]]*)\]\([^)]*\)/gu;

function oldExcerpt(markdown: string): string {
  return markdown
    .replace(/^---[\s\S]*?---\s*/u, '')
    .replaceAll(/^#{1,6}\s+.*$/gmu, '')
    .replaceAll(/```[\s\S]*?```/gu, '')
    .replaceAll(OLD_LINK, '$1')
    .replaceAll(/https?:\/\/\S+/gu, '')
    .replaceAll(/[>*_`~]/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, 280);
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function oldSlug(title: string, uniqueId: string): string | null {
  let kept = '';
  let count = 0;
  const text = title
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFC')
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '');
  for (const { segment } of graphemes.segment(text)) {
    const size = [...segment].length;
    if (count + size > 60) break;
    kept += segment;
    count += size;
  }
  const words = kept.replaceAll(/-+$/gu, '');
  if (!/[\p{L}\p{N}]/u.test(words)) return null;
  const slug = `${words}-${uniqueId.replaceAll('-', '').slice(0, 8)}`;
  return ['board', 'discover', 'sitemap'].includes(slug) ? null : slug;
}

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

const LINK_PIECES = ['[', ']', '(', ')', '!', '![', '](', 'a', ' ', '\n', '\u{1F600}'];
const EXCERPT_PIECES = [
  ...LINK_PIECES,
  '#',
  '## ',
  '```',
  '---',
  'https://x.test/a',
  '*',
  '>',
  '_',
  'word',
];
const SLUG_PIECES = [
  '-',
  '--',
  ' ',
  'a',
  'B',
  '\u00E9',
  'e\u0301',
  '\u0928\u093F',
  '1',
  '!',
  '\u{1F600}',
  '_',
];

describe('dropLinkTargets and the board excerpt keep the link regex results', () => {
  it('dropLinkTargets on 30,000 generated texts', () => {
    for (const text of parityCases(37, LINK_PIECES, 12, 30_000)) {
      expect(dropLinkTargets(text), JSON.stringify(text)).toBe(text.replaceAll(OLD_LINK, '$1'));
    }
  });

  it('publicationExcerpt on 20,000 generated articles', () => {
    for (const text of parityCases(41, EXCERPT_PIECES, 14, 20_000)) {
      expect(publicationExcerpt(text), JSON.stringify(text)).toBe(oldExcerpt(text));
    }
  });

  it.each([
    ['opening brackets', '['.repeat(HOSTILE_CHARS)],
    ['label closes with no target', '[a]'.repeat(HOSTILE_CHARS / 3)],
    ['targets that never close', '[a]('.repeat(HOSTILE_CHARS / 4)],
  ])('reads 200,000 characters of %s within the budget', (_name, text) => {
    expect(elapsedMs(() => publicationExcerpt(text))).toBeLessThan(BUDGET_MS);
  });
});

describe('derivePublicationSlug keeps its slugs', () => {
  it('on 20,000 generated titles', () => {
    for (const title of parityCases(43, SLUG_PIECES, 16, 20_000)) {
      expect(derivePublicationSlug(title, 'f3a1-77c2-9d'), JSON.stringify(title)).toBe(
        oldSlug(title, 'f3a1-77c2-9d'),
      );
    }
  });

  it('derives a slug from a 200,000-character dash title within the budget', () => {
    const title = `http://${'-'.repeat(HOSTILE_CHARS)}a`;
    expect(elapsedMs(() => derivePublicationSlug(title, 'f3a1-77c2-9d'))).toBeLessThan(BUDGET_MS);
    expect(derivePublicationSlug(title, 'f3a1-77c2-9d')).toBe('http-a-f3a177c2');
  });
});

describe('resolveCitationMarkers normalises citation urls with a loop', () => {
  it('numbers a bracketed url written with trailing slashes', () => {
    const citations = [{ evidenceId: 'a5505c418699ab68', url: 'https://example.com/a///' }];
    expect(resolveCitationMarkers('See [https://example.com/a].', citations)).toBe('See [1].');
  });

  it('reads a citation url of 200,000 slashes within the budget', () => {
    const citations = [
      { evidenceId: 'a5505c418699ab68', url: `https://x.test${'/'.repeat(HOSTILE_CHARS)}a` },
    ];
    expect(elapsedMs(() => resolveCitationMarkers('Plain text.', citations))).toBeLessThan(
      BUDGET_MS,
    );
  });
});
