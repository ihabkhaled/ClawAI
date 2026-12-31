import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PublicMarkdownRenderer } from '@/components/chat-shares/public-markdown-renderer';
import { MarkdownRenderer } from '@/lib/markdown';

const bold = (content: string): string[] => {
  const { container } = render(<MarkdownRenderer content={content} />);
  return [...container.querySelectorAll('strong')].map((node) => node.textContent ?? '');
};

const links = (content: string): { href: string | null; text: string | null }[] => {
  const { container } = render(<MarkdownRenderer content={content} />);
  return [...container.querySelectorAll('a')].map((a) => ({
    href: a.getAttribute('href'),
    text: a.textContent,
  }));
};

describe('markdown in text written without spaces', () => {
  it.each([
    ['**注意：**这是重点。', '注意：'],
    ['**重要。**次の文', '重要。'],
    ['これは**「重要」**です', '「重要」'],
    ['见**（附录）**部分', '（附录）'],
    ['**참고:**다음', '참고:'],
  ])('draws %s as bold', (content, words) => {
    expect(bold(content)).toEqual([words]);
    expect(document.body.textContent).not.toContain('**');
  });

  it('keeps stars as typed in Latin text and in code', () => {
    const { container } = render(
      <MarkdownRenderer content={'**Note:**text\n\n`**注意：**这`\n\n2**8'} />,
    );
    expect(container.querySelector('strong')).toBeNull();
    expect(container.textContent).toContain('**Note:**text');
    expect(container.querySelector('code')).toHaveTextContent('**注意：**这');
  });

  it.each([
    '详见 https://example.com/a。然后继续',
    '詳細はhttps://example.com/a、をご覧ください',
    'انظر https://example.com/a، ثم تابع',
    'آیا https://example.com/a؟ بله',
    'ดู https://example.com/a，ต่อ',
  ])('ends a bare address before the sentence goes on: %s', (content) => {
    expect(links(content)).toEqual([
      { href: 'https://example.com/a', text: 'https://example.com/a' },
    ]);
    expect(document.body.textContent).toBe(content);
  });

  it('leaves a written link and a non-Latin path whole', () => {
    expect(links('[看。这里](https://example.com)')[0]?.text).toBe('看。这里');
    expect(links('https://zh.wikipedia.org/wiki/中国')[0]?.text).toBe(
      'https://zh.wikipedia.org/wiki/中国',
    );
  });

  it('does the same on a shared page', () => {
    const { container } = render(
      <PublicMarkdownRenderer
        content="**注意：**见 https://example.com。好"
        truncatedLabel=""
        tableLabels={{} as never}
      />,
    );
    expect(container.querySelector('strong')).toHaveTextContent('注意：');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
  });
});
