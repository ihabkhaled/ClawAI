import { filterPromptInjection } from '../../../common/utilities/content-safety.utility';
import {
  sharedTokenCount,
  significantTokens,
} from '../../research/utilities/thread-memory.utility';
import { DEEP_PAGE_ADDRESSED_PATTERNS } from '../../validation/constants/claim-model.constants';
import { jsonOf } from '../../validation/utilities/claim-model-parse.utility';
import { dataBlock, promptLine } from '../../validation/utilities/claim-model-prompt.utility';
import {
  DEEP_NOTE_LINK_PATTERN,
  DEEP_NOTE_MARKER_PATTERN,
  DEEP_NOTES_SYSTEM,
} from '../constants/deep-planner.constants';
import { noteEntrySchema, notesReplySchema } from '../schemas/deep-notes.schema';
import type { ModelPrompt } from '../../validation/types/claim-model.types';
import type { DeepNotePage, DeepNoteResult, DeepPlannerLimits } from '../types/deep-planner.types';

const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

/** Look-alike letters folded (NFKC) and invisible characters removed, so no word is split or disguised unseen. */
export const visibleText = (text: string): string =>
  text.normalize('NFKC').replaceAll(INVISIBLE, '').normalize('NFC');

/** Web text as a model is sent it: visible characters on one line. */
export const plainWebText = (text: string): string => promptLine(visibleText(text));

const talksToAModel = (text: string): boolean =>
  filterPromptInjection(text).detected.length > 0 ||
  DEEP_PAGE_ADDRESSED_PATTERNS.some((pattern) => pattern.test(text));

/**
 * A page that talks to a model is kept as a plain source and never shown to one. Checked as it arrived and as it
 * would be sent, so an instruction split over lines or hidden in it is found either way.
 */
export const pageAddressesAModel = (
  page: Pick<DeepNotePage, 'title' | 'snippet'> & { note?: string | null },
): boolean => {
  const parts = [page.title ?? '', page.snippet, page.note ?? ''];
  return [parts, parts.map(plainWebText)].some((texts) => talksToAModel(texts.join('\n')));
};

/**
 * The pages worth a note, chosen by a free filter (no model): the words a page shares with the topic and the
 * sub-questions, then the search score. A page already tried is never offered again. At most `limit`.
 */
export function selectPagesToStudy(
  pages: readonly DeepNotePage[],
  questions: readonly string[],
  limit: number,
): DeepNotePage[] {
  const wanted = significantTokens(questions.join(' '));
  return pages
    .map((page) => ({
      page,
      shared: sharedTokenCount(
        wanted,
        significantTokens(`${page.title ?? ''} ${page.snippet.slice(0, 2000)}`),
      ),
    }))
    .sort(
      (a, b) =>
        b.shared - a.shared || b.page.score - a.page.score || a.page.id.localeCompare(b.page.id),
    )
    .slice(0, Math.max(0, limit))
    .map(({ page }) => page);
}

/** Pages of one call: numbered 1..n, each page's text between the nonce markers as untrusted input. */
export function notesPrompt(
  question: string,
  pages: readonly DeepNotePage[],
  limits: Pick<DeepPlannerLimits, 'notesPageChars'>,
  nonce: string,
): ModelPrompt {
  return {
    system: DEEP_NOTES_SYSTEM,
    user: dataBlock(
      [
        `Question: ${promptLine(question)}`,
        ...pages.flatMap((page, index) => [
          `Page ${String(index + 1)} (${promptLine(page.host)}): ${plainWebText(page.title ?? '')}`,
          `  ${plainWebText(page.snippet.slice(0, limits.notesPageChars * 2)).slice(0, limits.notesPageChars)}`,
        ]),
      ],
      nonce,
    ),
  };
}

/** A note as one plain line: no address, no citation of its own, cut to the limit. Empty = nothing worth keeping. */
export function cleanNote(raw: string, maxChars: number): string {
  const line = promptLine(
    promptLine(raw.slice(0, maxChars * 3))
      .replaceAll(DEEP_NOTE_LINK_PATTERN, ' ')
      .replaceAll(DEEP_NOTE_MARKER_PATTERN, ' '),
  ).slice(0, maxChars);
  // A note that talks to a model is the page's instruction coming back through the answer: dropped.
  return talksToAModel(line) ? '' : line;
}

/**
 * The notes of one reply, by page id. A page the model did not name, named twice, or whose number was never sent is
 * not in the result; the caller keeps it as a plain source. A reply that is not JSON gives none.
 */
export function notesFromReply(
  reply: string,
  pages: readonly DeepNotePage[],
  limits: Pick<DeepPlannerLimits, 'notesNoteChars'>,
): DeepNoteResult[] {
  const parsed = notesReplySchema.safeParse(jsonOf(reply));
  if (!parsed.success) {
    return [];
  }
  const seen = new Set<number>();
  const results: DeepNoteResult[] = [];
  for (const raw of parsed.data.notes) {
    const entry = noteEntrySchema.safeParse(raw);
    const page = entry.success ? pages.at(entry.data.page - 1) : undefined;
    if (entry.success && page !== undefined && !seen.has(entry.data.page)) {
      seen.add(entry.data.page);
      results.push({ id: page.id, note: cleanNote(entry.data.note, limits.notesNoteChars) });
    }
  }
  return results;
}
