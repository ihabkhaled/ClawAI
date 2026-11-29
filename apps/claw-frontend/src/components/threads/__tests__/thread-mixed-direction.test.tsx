import { ThreadPublicationType } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ThreadArticleMarkdown } from '@/components/threads/article/thread-article-markdown';
import { ThreadCommentBody } from '@/components/threads/community/thread-comment-body';
import { ThreadListStatus } from '@/enums/thread-list-status.enum';
import type { ThreadArticleLabels } from '@/types/thread-article.types';
import type { ThreadBoardItem } from '@/types/thread-board.types';
import type { ThreadListItem } from '@/types/thread-list.types';

import { BoardCard } from '../board/board-card';
import { ThreadListRow } from '../thread-list-row';

// Mixed-direction text (2026-11-29): a Thread's cards and article blocks read in the direction of
// their own text, not of the page's language or of the article's language alone.

vi.mock('@/hooks/use-locale', () => ({ useLocale: () => ({ locale: 'en', dir: 'ltr' }) }));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    locale: 'en',
    t: (key: string) => (key === 'chat.untitled' ? 'Untitled' : key),
  }),
}));
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const labels: ThreadArticleLabels = {
  toc: 'On this page',
  copyLink: 'Copy link',
  linkCopied: 'Copied',
  note: 'Note',
  tip: 'Tip',
  warning: 'Warning',
  shortenedTable: { shortened: '{shownRows}/{totalRows}', hidden: 'hidden', download: 'get' },
};

const ARABIC = 'تعرّف على نموذج Claude وكيف يساعدك في كتابة الأكواد';
const ENGLISH = 'A paragraph written entirely in English for the contrast.';

function renderArticle(markdown: string): HTMLElement {
  const { container } = render(
    <ThreadArticleMarkdown markdown={markdown} labels={labels} truncatedLabel="cut" />,
  );
  return container;
}

describe('Thread article blocks', () => {
  const ARTICLE = [
    `## ${ARABIC}`,
    '',
    ARABIC,
    '',
    ENGLISH,
    '',
    `- ${ARABIC}`,
    `- ${ENGLISH}`,
    '',
    `> **Note:** ${ARABIC}`,
    '',
    `> ${ENGLISH}`,
    '',
    '| الاسم | Price |',
    '| --- | --- |',
    '| عنصر | 10 |',
    '',
    '```ts',
    'const a = 1;',
    '```',
  ].join('\n');

  it('gives a heading, paragraphs, lists, a callout, a quote and a table their own direction', () => {
    const container = renderArticle(ARTICLE);

    expect(container.querySelector('h2')).toHaveAttribute('dir', 'rtl');
    const paragraphs = Array.from(container.querySelectorAll('p'));
    const arabicParagraph = paragraphs.find((node) => node.textContent === ARABIC);
    const englishParagraph = paragraphs.find((node) => node.textContent === ENGLISH);
    expect(arabicParagraph).toHaveAttribute('dir', 'rtl');
    expect(englishParagraph).toHaveAttribute('dir', 'ltr');

    expect(container.querySelector('[data-callout]')).toHaveAttribute('dir', 'rtl');
    const quote = Array.from(container.querySelectorAll('blockquote')).find(
      (node) => !node.hasAttribute('data-callout'),
    );
    expect(quote).toHaveAttribute('dir', 'ltr');

    const table = container.querySelector('table');
    expect(table).toHaveAttribute('dir', 'rtl');
    // The scroll box takes the table's direction, so a wide right-to-left table opens at its first column.
    expect(table?.parentElement).toHaveAttribute('dir', 'rtl');
    expect(container.querySelector('pre')).toHaveAttribute('dir', 'ltr');
  });

  it('lets an English article carry an Arabic block that reads right to left', () => {
    const container = renderArticle(`## Overview\n\n${ENGLISH}\n\n${ARABIC}`);
    const paragraphs = Array.from(container.querySelectorAll('p'));
    expect(paragraphs[0]).toHaveAttribute('dir', 'ltr');
    expect(paragraphs[1]).toHaveAttribute('dir', 'rtl');
  });

  it('writes a direction only from the text, never from model HTML', () => {
    const container = renderArticle('<p dir="rtl">hello</p>\n\nPlain text only.');
    expect(container.querySelector('[dir="rtl"]')).toBeNull();
  });
});

describe('Thread cards', () => {
  const boardItem: ThreadBoardItem = {
    slug: 'a',
    title: `دليل ${'Claude'} للمبرمجين`,
    excerpt: ARABIC,
    contentLocale: 'ar',
    publicationType: ThreadPublicationType.ARTICLE,
    publishedAt: '2026-10-01T00:00:00Z',
    readingMinutes: 4,
    sourceCount: 2,
    likeCount: 5,
    commentCount: 1,
    viewCount: 9,
    viewerReaction: null,
  };

  it('a board card reads its title and excerpt in their own direction on the English UI', () => {
    render(<BoardCard item={boardItem} />);
    expect(screen.getByText(boardItem.title)).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText(ARABIC)).toHaveAttribute('dir', 'rtl');
  });

  it('a board card with an English title stays left to right', () => {
    render(<BoardCard item={{ ...boardItem, title: 'Local-first AI', excerpt: ENGLISH }} />);
    expect(screen.getByText('Local-first AI')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByText(ENGLISH)).toHaveAttribute('dir', 'ltr');
  });

  it('the list row link follows its title', () => {
    const base: ThreadListItem = {
      id: 'p1',
      title: ARABIC,
      slug: 's',
      createdAt: '2026-10-30T10:00:00.000Z',
      updatedAt: '2026-10-30T10:00:00.000Z',
      status: ThreadListStatus.READY,
      publishedAt: null,
      failure: null,
      canPublish: false,
      canDelete: false,
    };
    render(
      <ul>
        <ThreadListRow
          item={base}
          onPublish={vi.fn()}
          isPublishing={false}
          publishError={null}
          onDelete={vi.fn()}
        />
      </ul>,
    );
    expect(screen.getByRole('link', { name: ARABIC })).toHaveAttribute('dir', 'rtl');
  });

  it('a comment reads right to left even when it opens with an English name', () => {
    render(<ThreadCommentBody content={ARABIC} mentions={[]} />);
    expect(screen.getByText(ARABIC).closest('p')).toHaveAttribute('dir', 'rtl');
  });
});
