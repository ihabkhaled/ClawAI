import type { ReactElement } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { THREAD_ARTICLE_MAX_RENDER_CHARS } from '@/constants/thread-article.constants';
import { rehypeShortenedTables } from '@/lib/markdown/rehype-shortened-tables';
import { rehypeTextDirection } from '@/lib/markdown/rehype-text-direction';
import { rehypeThreadHeadings } from '@/lib/markdown/rehype-thread-headings';
import { createThreadArticleComponents } from '@/lib/markdown/thread-article-components';
import type { ThreadArticleMarkdownProps } from '@/types/thread-article.types';
import { shortenMarkdownTables } from '@/utilities/markdown-table-limit.utility';

/**
 * Renders a Thread article as rich, safe HTML. Safety is structural, not a blocklist: raw HTML in
 * the source is dropped (`skipHtml`, and no `rehype-raw` anywhere), images are never loaded (an
 * alt-text placeholder renders instead), every link is scheme-checked, and a character cap bounds
 * the work. The page owns the one h1; the body starts at h2.
 *
 * Each block takes its own direction from its text (`rehypeTextDirection`, 2026-11-29): the article
 * keeps the direction of its language, and a block that reads the other way (an English quotation
 * in an Arabic article, an Arabic aside in an English one) is laid out its own way. The plugin only
 * walks the tree, so it parses no HTML.
 */
export function ThreadArticleMarkdown({
  markdown,
  title,
  labels,
  truncatedLabel,
}: ThreadArticleMarkdownProps): ReactElement {
  const truncated = markdown.length > THREAD_ARTICLE_MAX_RENDER_CHARS;
  const capped = truncated ? markdown.slice(0, THREAD_ARTICLE_MAX_RENDER_CHARS) : markdown;
  // Table parsing is quadratic in cells; this runs on the server render too.
  const shortened = shortenMarkdownTables(capped);
  return (
    <>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[
          [rehypeThreadHeadings, { title }],
          [rehypeShortenedTables, { tables: shortened.tables, labels: labels.shortenedTable }],
          rehypeTextDirection,
        ]}
        skipHtml
        components={createThreadArticleComponents(labels)}
      >
        {shortened.markdown}
      </ReactMarkdown>
      {truncated ? (
        <p className="text-muted-foreground mt-1 text-xs italic">{truncatedLabel}</p>
      ) : null}
    </>
  );
}
