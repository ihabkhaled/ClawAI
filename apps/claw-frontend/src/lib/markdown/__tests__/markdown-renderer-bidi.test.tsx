import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { BidiPlainText } from '@/components/chat/bidi-plain-text';
import { PublicMarkdownRenderer } from '@/components/chat-shares/public-markdown-renderer';
import { MarkdownRenderer } from '@/lib/markdown/markdown-renderer';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));

const ANSWER = [
  '**ببساطة:**',
  '',
  '- يوم السبت 5 ديسمبر 2026، حدث ختامي اسمه **Out of Time** [1].',
  '- Epic رسمياً ويعلن نهاية الحقبة: `"The epic conclusion begins December 5"`',
  '- Solid Gold Captain Outfit',
  '',
  '*(القاهرة = UTC+2 شتاءً، والحدث 7 مساءً UTC، فالنتيجة 9 مساءً.)*',
  '',
  '> اقتباس من المصدر',
  '',
  '| الوقت | Reward |',
  '| --- | --- |',
  '| 9 مساءً | Golden Umbrella |',
  '| 2026 | https://example.com/a |',
  '',
  '```ts',
  'const a = 1;',
  '```',
].join('\n');

const CITATIONS = [{ index: 1, url: 'https://example.com/news', title: 'News', snippet: '' }];

describe('MarkdownRenderer — mixed-direction text', () => {
  it('sets dir on the paragraph, list, items, quote, table and cells', () => {
    const { container } = render(<MarkdownRenderer content={ANSWER} citations={CITATIONS} />);

    for (const selector of ['p', 'ul', 'blockquote', 'blockquote p', 'table']) {
      expect(container.querySelector(selector), selector).toHaveAttribute('dir', 'rtl');
    }
    const items = container.querySelectorAll('li');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveAttribute('dir', 'rtl');
    expect(items[1]).toHaveAttribute('dir', 'rtl');
    const cells = Array.from(container.querySelectorAll('td'));
    expect(cells.map((cell) => cell.getAttribute('dir'))).toEqual(['rtl', 'ltr', null, null]);
    expect(container.querySelector('table')?.parentElement).toHaveAttribute('dir', 'rtl');
  });

  it('keeps the bullet on the list side and isolates an English item inside it', () => {
    const { container } = render(<MarkdownRenderer content={ANSWER} />);
    const english = container.querySelectorAll('li')[2];

    expect(english).toHaveAttribute('dir', 'rtl');
    expect(english?.querySelector(':scope > bdi')).toHaveAttribute('dir', 'ltr');
    expect(english?.querySelector('bdi')).toHaveTextContent('Solid Gold Captain Outfit');
  });

  it('isolates inline code, code blocks, links and citations', () => {
    const { container } = render(<MarkdownRenderer content={ANSWER} citations={CITATIONS} />);

    for (const code of Array.from(container.querySelectorAll('code'))) {
      expect(code).toHaveAttribute('dir', 'ltr');
    }
    expect(container.querySelector('li code')).toHaveClass('[unicode-bidi:isolate]');
    expect(container.querySelector('pre')).toHaveAttribute('dir', 'ltr');
    expect(container.querySelector('pre')).toHaveClass('[unicode-bidi:isolate]');
    const citation = screen.getByRole('link', { name: 'News — example.com' });
    expect(citation).toHaveAttribute('dir', 'ltr');
    expect(citation).toHaveClass('[unicode-bidi:isolate]');
    expect(container.querySelector('td a')).toHaveAttribute('dir', 'ltr');
  });

  it('leaves an English answer left to right, even with one Arabic word', () => {
    const { container } = render(
      <MarkdownRenderer content={'## The plan\n\nThe event is the end, or نهاية, of an era.'} />,
    );
    expect(container.querySelector('h2')).toHaveAttribute('dir', 'ltr');
    expect(container.querySelector('p')).toHaveAttribute('dir', 'ltr');
  });

  it('gives a block with no letters no direction of its own', () => {
    const { container } = render(<MarkdownRenderer content="2026" />);
    expect(container.querySelector('p')).not.toHaveAttribute('dir');
  });

  it('computes details and summary, and a nested list by itself', () => {
    const { container } = render(
      <MarkdownRenderer
        content={
          '<details>\n<summary>الإجابة</summary>\n\n- عنصر عربي\n  - nested English item\n\n</details>'
        }
      />,
    );
    expect(container.querySelector('details')).toHaveAttribute('dir', 'rtl');
    expect(container.querySelector('summary')).toHaveAttribute('dir', 'rtl');
    expect(container.querySelector('li ul')).toHaveAttribute('dir', 'ltr');
    expect(container.querySelector('li li')).toHaveAttribute('dir', 'ltr');
    expect(container.querySelector('li')).toHaveAttribute('dir', 'rtl');
  });

  it('never keeps a dir written by model HTML', () => {
    const { container } = render(
      <MarkdownRenderer
        content={
          'Plain <b dir="rtl">bold</b> <mark dir="sideways">m</mark>\n\n<details dir="rtl">\n<summary dir="auto">English</summary>\n\nBody\n\n</details>'
        }
      />,
    );
    expect(container.querySelector('b')).not.toHaveAttribute('dir');
    expect(container.querySelector('mark')).not.toHaveAttribute('dir');
    expect(container.querySelector('details')).toHaveAttribute('dir', 'ltr');
    expect(container.querySelector('summary')).toHaveAttribute('dir', 'ltr');
    expect(container.innerHTML).not.toContain('sideways');
  });
});

describe('PublicMarkdownRenderer — mixed-direction text', () => {
  it('uses the same direction rules on a share page', () => {
    const { container } = render(
      <PublicMarkdownRenderer
        content={ANSWER}
        truncatedLabel="cut"
        tableLabels={{ shortened: 'cut', hidden: 'hidden', download: 'get' }}
      />,
    );
    for (const selector of ['p', 'ul', 'li', 'blockquote', 'table', 'td']) {
      expect(container.querySelector(selector), selector).toHaveAttribute('dir', 'rtl');
    }
    expect(container.querySelector('pre')).toHaveAttribute('dir', 'ltr');
    expect(container.querySelector('li code')).toHaveAttribute('dir', 'ltr');
  });
});

describe('BidiPlainText — user bubble and streaming text', () => {
  it('sets a direction per line, keeps the text and puts the cursor in the last line', () => {
    const content = 'و هل دا معناه انهظ\nIs that the end?';
    const { container } = render(
      <BidiPlainText content={content} trailing={<span data-testid="cursor" />} />,
    );
    const lines = container.querySelectorAll('div > span');
    expect(container.firstElementChild).toHaveAttribute('dir', 'rtl');
    expect(lines[0]).toHaveAttribute('dir', 'rtl');
    expect(lines[1]).toHaveAttribute('dir', 'ltr');
    expect(lines[1]).toContainElement(screen.getByTestId('cursor'));
    expect(container.textContent).toBe(content);
  });
});
