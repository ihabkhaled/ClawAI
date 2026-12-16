import { SERPAPI_EXTRA_ROW_MAX_CHARS } from '../../../common/constants/search.constants';
import { SearchProviderKind } from '../../../common/enums/search-provider-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import {
  serpApiAnswerBoxSchema,
  serpApiExtrasSchema,
  serpApiRelatedQuestionSchema,
} from '../schemas/provider-reply.schema';
import { canonicalUrlKey } from './canonical-url.utility';
import type { SearchResult } from '../types/search.types';

/** Plain text, one line, bounded: a snippet of someone else's page is data, never markup or instructions. */
function boundedText(value: string): string {
  return value.replaceAll(/\s+/gu, ' ').trim().slice(0, SERPAPI_EXTRA_ROW_MAX_CHARS);
}

function extraRow(
  kind: 'answer_box' | 'related_question',
  url: string,
  title: string | undefined,
  snippet: string,
  organicCount: number,
  index: number,
): SearchResult {
  return {
    id: sha1Short(`${kind}:${url}`),
    title: title ?? url,
    url,
    snippet: boundedText(snippet),
    publishedAt: null,
    freshness: null,
    // Below every organic row: these are extra evidence, never a ranking claim over Google's own order.
    score: Math.max(0, 0.5 - (organicCount + index) * 0.01),
    providerKind: SearchProviderKind.SERPAPI,
    raw: { serpApiRow: kind },
  };
}

/**
 * The answer box (at most one) and the "people also ask" rows of a Google answer as extra results, at most `limit`
 * in all, answer box first. A row with no web address or no text is left out, so is a page the organic results
 * already list. `body` is the parsed JSON of the answer; anything unreadable gives none.
 */
export function serpApiExtraRows(
  body: unknown,
  organic: readonly SearchResult[],
  limit: number,
): SearchResult[] {
  if (limit <= 0) {
    return [];
  }
  const extras = serpApiExtrasSchema.safeParse(body);
  if (!extras.success) {
    return [];
  }
  const seen = new Set(organic.map((row) => canonicalUrlKey(row.url)));
  const rows: SearchResult[] = [];
  const add = (row: SearchResult): void => {
    const key = canonicalUrlKey(row.url);
    if (rows.length < limit && row.snippet !== null && row.snippet.length > 0 && !seen.has(key)) {
      seen.add(key);
      rows.push(row);
    }
  };
  const box = serpApiAnswerBoxSchema.safeParse(extras.data.answer_box);
  if (box.success && box.data.link !== undefined) {
    const answer = box.data.answer ?? box.data.result ?? box.data.snippet;
    add(
      extraRow(
        'answer_box',
        box.data.link,
        box.data.title,
        answer ?? '',
        organic.length,
        rows.length,
      ),
    );
  }
  for (const candidate of extras.data.related_questions ?? []) {
    const related = serpApiRelatedQuestionSchema.safeParse(candidate);
    if (related.success && related.data.link !== undefined && related.data.snippet !== undefined) {
      const question = related.data.question === undefined ? '' : `${related.data.question}: `;
      add(
        extraRow(
          'related_question',
          related.data.link,
          related.data.title,
          `${question}${related.data.snippet}`,
          organic.length,
          rows.length,
        ),
      );
    }
  }
  return rows;
}
