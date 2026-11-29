import { createHash } from 'node:crypto';

/** The identity of an article's text and citations; a review verdict is bound to it. */
export function hashPublicationContent(content: {
  markdown: string;
  citations: Array<{ evidenceId: string; url: string }>;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        markdown: content.markdown,
        citations: content.citations.map(({ evidenceId, url }) => ({ evidenceId, url })),
      }),
    )
    .digest('hex');
}
