// M3, readers that work on a page we already have: JSON-LD article and oEmbed discovery.
import {
  articleFromJsonLd,
  decodeEntities,
  extractJsonLd,
  extractLinkTags,
} from '../lib/extract.mjs';

export function runJsonLd(ctx, slot, page) {
  if (page === null || page.result.error != null || !/html/u.test(page.result.contentType)) {
    return;
  }
  const article = articleFromJsonLd(extractJsonLd(page.result.body));
  if (article === null) {
    return;
  }
  const reads = article.bodyChars >= ctx.options.minTextChars ? [slot] : [];
  ctx.addRow({
    method: 'M3',
    route: 'json-ld',
    kind: slot,
    slot,
    url: page.url,
    page,
    reads,
    cls: 'LIVE',
    evidence: article.headline !== '' || article.description !== '',
    textChars: article.bodyChars,
    extra: {
      outcome: reads.length > 0 ? 'READ' : 'THIN',
      reason: reads.length > 0 ? null : 'headline_only',
    },
  });
}

/** The first oEmbed endpoint the home or article page declares; the answer proves a title and author, not article text. */
export async function runOembed(ctx, pages) {
  for (const page of pages) {
    if (page === null || page.result.error != null || !/html/u.test(page.result.contentType)) {
      continue;
    }
    const link = extractLinkTags(page.result.body).find(
      (entry) => entry.type.includes('oembed') && entry.href !== '',
    );
    if (link === undefined) {
      continue;
    }
    const url = new URL(link.href, page.result.finalUrl).toString();
    const answer = await ctx.json(url);
    const title = typeof answer.data?.title === 'string' ? answer.data.title : '';
    const author = typeof answer.data?.author_name === 'string' ? answer.data.author_name : '';
    const html =
      typeof answer.data?.html === 'string'
        ? decodeEntities(answer.data.html.replace(/<[^>]*>/gu, ' ')).trim()
        : '';
    ctx.addRow({
      method: 'M3',
      route: 'oembed',
      kind: 'oembed',
      url,
      page: answer.page,
      evidence: title !== '' || html !== '',
      found: 'page-link',
      textChars: title.length + author.length + html.length,
      extra: {
        outcome: answer.data === null ? 'THIN' : 'READ',
        reason: answer.data === null ? 'not_oembed' : null,
      },
    });
    return;
  }
}
