import { describe, expect, it } from 'vitest';

import { splitLiveMarkdown } from '@/utilities/live-markdown-parts.utility';

const texts = (content: string): string[] => splitLiveMarkdown(content).settled.map((b) => b.text);

describe('splitLiveMarkdown', () => {
  it('settles a block once the next one starts and keeps the last one as the tail', () => {
    expect(splitLiveMarkdown('# Title\n\nFirst paragraph.\n\nSecond')).toEqual({
      settled: [
        { key: '0', text: '# Title' },
        { key: '9', text: 'First paragraph.' },
      ],
      tail: 'Second',
    });
  });

  it('keeps a paragraph in the tail until a following line arrives', () => {
    expect(splitLiveMarkdown('Alone\n\n')).toEqual({ settled: [], tail: 'Alone\n\n' });
  });

  it('never cuts inside a code fence, open or closed', () => {
    expect(texts('```ts\nconst a = 1;\n\nconst b = 2;')).toEqual([]);
    expect(texts('```ts\nconst a = 1;\n\nconst b = 2;\n```\n\nafter')).toEqual([
      '```ts\nconst a = 1;\n\nconst b = 2;\n```',
    ]);
    expect(texts('~~~~\n~~~\n\nstill code')).toEqual([]);
  });

  it('keeps a loose list and an indented continuation together', () => {
    expect(texts('1. one\n\n2. two\n\n   more of two\n\nAfter the list')).toEqual([
      '1. one\n\n2. two\n\n   more of two',
    ]);
    // "2" may still become "2." so it is not cut off yet.
    expect(texts('1. one\n\n2')).toEqual([]);
  });

  it('never cuts inside an HTML block the sanitizer keeps', () => {
    const details = '<details><summary>Answer</summary>\n\nB is right.\n\n</details>';
    expect(texts(`${details}\n\nnext`)).toEqual([details]);
    expect(texts('<details>\n\nopen still\n\nmore')).toEqual([]);
  });

  it('does not read a fence out of an inline code line', () => {
    expect(texts('``` not ` a fence\n\nnext')).toEqual(['``` not ` a fence']);
  });

  it('keeps the keys stable while the answer grows', () => {
    const first = splitLiveMarkdown('a\n\nb');
    const later = splitLiveMarkdown('a\n\nb\n\nc');
    expect(later.settled[0]).toEqual(first.settled[0]);
  });

  it('reads a 200,000 character hostile answer in one pass', () => {
    const hostile = `${'- '.repeat(20_000)}\n\n${'`'.repeat(40_000)}\n${'<details'.repeat(10_000)}\n${'a\n\n'.repeat(10_000)}`;
    const started = performance.now();
    splitLiveMarkdown(hostile);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});
