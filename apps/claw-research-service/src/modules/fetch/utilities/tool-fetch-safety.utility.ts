import { WITHHELD_PAGE_NOTICE } from '../../../common/constants/content-safety.constants';
import { filterPromptInjection } from '../../../common/utilities/content-safety.utility';
import type { FetchResult, ToolFetchView } from '../types/fetch.types';

/** A page that instructs a model gives the `web_fetch` tool a notice: no text, no title, no links. */
export function withoutInstructions(view: ToolFetchView): ToolFetchView {
  const found = filterPromptInjection(`${view.title ?? ''}\n${view.content}`).detected;
  return found.length === 0
    ? view
    : { ...view, title: null, content: WITHHELD_PAGE_NOTICE, links: [] };
}

/** The same for a chat surface that reads `/research/fetch` itself: no text, so the page is not counted as read. */
export function withoutInstructionsForReader(page: FetchResult): FetchResult {
  const title = page.title ?? '';
  if (filterPromptInjection(`${title}\n${page.content}`).detected.length === 0) {
    return page;
  }
  const { rawHtml: _withheld, ...rest } = page;
  const titleInstructs = filterPromptInjection(title).detected.length > 0;
  return { ...rest, title: titleInstructs ? null : page.title, content: '', links: [] };
}
