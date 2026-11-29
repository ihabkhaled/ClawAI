import { readableTitle } from '../../../processing/utilities/context-brief.utility';
import { webHost } from '../../../processing/utilities/stream-prompt.utility';
import type { HighlightResearchNoteInput } from '../../contracts/types/highlight-research.types';
import {
  HIGHLIGHT_NOTE_HOST_MAX_CHARS,
  HIGHLIGHT_NOTE_SNIPPET_MAX_CHARS,
  HIGHLIGHT_NOTE_TITLE_MAX_CHARS,
  HIGHLIGHT_NOTE_URL_MAX_CHARS,
  HIGHLIGHT_RESEARCH_MAX_REPLY_ITEMS,
  HIGHLIGHT_RESEARCH_MAX_RESULTS,
} from '../constants/highlight-research.constants';
import { cleanHighlightText, cutHighlightText } from './highlight-untrusted-text.utility';

/** An http(s) address short enough to show as a link, else null. */
function displayUrl(value: string): string | null {
  if (value.length > HIGHLIGHT_NOTE_URL_MAX_CHARS) return null;
  const protocol = URL.canParse(value) ? new URL(value).protocol : '';
  return protocol === 'https:' || protocol === 'http:' ? value : null;
}

/** Search items as notes: cleaned text, the host without `www.`, the address for display only. */
export function toHighlightResearchNotes(
  query: string,
  items: readonly { title?: string | null | undefined; url: string; snippet: string }[],
): HighlightResearchNoteInput[] {
  return items
    .slice(0, HIGHLIGHT_RESEARCH_MAX_REPLY_ITEMS)
    .flatMap((item) => {
      const url = displayUrl(item.url);
      const host = url === null ? null : webHost(url);
      // Entities such as `&lsquo;` are decoded first, so what they hide is cleaned too.
      const title = cleanHighlightText(
        readableTitle(cutHighlightText(item.title ?? '', HIGHLIGHT_NOTE_URL_MAX_CHARS)),
        HIGHLIGHT_NOTE_TITLE_MAX_CHARS,
      );
      const snippet = cleanHighlightText(item.snippet, HIGHLIGHT_NOTE_SNIPPET_MAX_CHARS);
      if (url === null || host === null || (title === '' && snippet === '')) return [];
      const name = cutHighlightText(host.replace(/^www\./u, ''), HIGHLIGHT_NOTE_HOST_MAX_CHARS);
      return [{ query, title, snippet, host: name, url }];
    })
    .slice(0, HIGHLIGHT_RESEARCH_MAX_RESULTS);
}
