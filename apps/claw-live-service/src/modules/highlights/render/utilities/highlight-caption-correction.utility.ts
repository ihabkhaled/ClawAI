import { baseLanguage, scriptLanguage } from '../../../../common/utilities/language.utility';
import { introducesLinksOrMarkup } from '../../../../common/utilities/plain-text.utility';
import type { HighlightModelPrompt } from '../../contracts/types/highlight-model.types';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_CAPTION_CORRECTION_DROP_SHARE,
  HIGHLIGHT_CAPTION_CORRECTION_GROWTH,
  HIGHLIGHT_CAPTION_CORRECTION_SHRINK,
  HIGHLIGHT_CAPTION_CORRECTION_SLACK_CHARS,
  HIGHLIGHT_CAPTION_CORRECTION_SYSTEM_PROMPT,
  HIGHLIGHT_CAPTION_CORRECTION_TERM_CHARS,
  HIGHLIGHT_CAPTION_CORRECTION_TERMS,
  HIGHLIGHT_CAPTION_CORRECTION_TITLE_CHARS,
} from '../constants/highlight-caption-correction.constants';
import type {
  HighlightAcceptedCorrections,
  HighlightCaptionContext,
  HighlightCaptionCorrectionReply,
  HighlightCaptionLineToTranslate,
  HighlightSpokenPhrase,
} from '../types/highlight-caption.types';
import { highlightScriptFamily } from './highlight-caption-script.utility';
import { highlightCaptionText } from './highlight-caption-sanitize.utility';
import { highlightDominantLanguage } from './highlight-caption-timing.utility';

/**
 * The research terms of a job's brief that help hear it: glossary terms with their aliases, then the
 * names of its entities, plain text, each cut, none repeated, at most the prompt's share.
 */
export function highlightCorrectionTerms(brief: HighlightResearchBrief | null): string[] {
  if (brief === null) return [];
  const raw = [
    ...brief.glossary.flatMap((entry) => [entry.term, ...entry.aliases]),
    ...brief.entities.flatMap((entry) => [entry.name, ...entry.aliases]),
  ];
  const terms = new Set<string>();
  for (const term of raw) {
    const clean = cleanHighlightText(term, HIGHLIGHT_CAPTION_CORRECTION_TERM_CHARS);
    if (clean !== '') terms.add(clean);
    if (terms.size >= HIGHLIGHT_CAPTION_CORRECTION_TERMS) break;
  }
  return [...terms];
}

/** True when a line is written in the clip's spoken script, or no script is known. */
export function highlightInScript(line: string, family: string | null): boolean {
  return family === null || highlightScriptFamily(line) === family;
}

export function highlightCorrectionTitle(title: string | null): string {
  return cleanHighlightText(title ?? '', HIGHLIGHT_CAPTION_CORRECTION_TITLE_CHARS);
}

/**
 * The correction prompt. Everything that came from the video (lines, context) and from the web
 * (title, terms) is data in the user message only, as JSON inside delimiters. Caption text holds no
 * `<` or `>` (it was cleaned), so none of it can close a delimiter.
 */
export function highlightCorrectionPrompt(input: {
  lines: readonly HighlightCaptionLineToTranslate[];
  language: string;
  title: string;
  terms: readonly string[];
  context: HighlightCaptionContext;
}): HighlightModelPrompt {
  const { lines, language, title, terms, context } = input;
  const plain = (items: readonly string[]): string =>
    JSON.stringify(items.map((item) => highlightCaptionText(item)));
  return {
    system: HIGHLIGHT_CAPTION_CORRECTION_SYSTEM_PROMPT,
    user: [
      `LANGUAGE: ${language}`,
      `TITLE: ${title === '' ? '(none)' : title}`,
      `TERMS: ${terms.length === 0 ? '(none)' : JSON.stringify(terms)}`,
      `<context_before>\n${plain(context.before)}\n</context_before>`,
      `<captions>\n${JSON.stringify(lines)}\n</captions>`,
      `<context_after>\n${plain(context.after)}\n</context_after>`,
    ].join('\n'),
  };
}

/**
 * A line the speech model reported in a language other than the clip's own (an Azerbaijani line in
 * English speech): it is probably misheard, so it is kept only when a correction vouches for it.
 */
export function highlightUntrustedPhrases(phrases: readonly HighlightSpokenPhrase[]): Set<number> {
  const spoken = highlightDominantLanguage(phrases);
  const untrusted = new Set<number>();
  if (spoken === null) return untrusted;
  for (const [id, phrase] of phrases.entries()) {
    const reported = baseLanguage(phrase.language);
    if (reported !== null && reported !== spoken && scriptLanguage(phrase.text) !== spoken) {
      untrusted.add(id);
    }
  }
  return untrusted;
}

function lengthWithinBound(heard: string, corrected: string): boolean {
  const slack = HIGHLIGHT_CAPTION_CORRECTION_SLACK_CHARS;
  return (
    corrected.length <= Math.ceil(heard.length * HIGHLIGHT_CAPTION_CORRECTION_GROWTH) + slack &&
    corrected.length >= Math.floor(heard.length * HIGHLIGHT_CAPTION_CORRECTION_SHRINK) - slack
  );
}

/**
 * The usable part of one correction reply, or null when the reply itself is not believable (more
 * items than lines were given, or most of the lines dropped), which is a retry. A correction may
 * only touch a line that was asked for, once, and only within these bounds: no link or markup the
 * heard line did not carry, a length near the heard one, and the script the clip is spoken in. Any
 * other correction is refused and the heard line stays. A reply can never add a line: an id that was
 * not asked, or repeated, is ignored.
 */
export function highlightAcceptedCorrections(
  asked: readonly HighlightCaptionLineToTranslate[],
  reply: HighlightCaptionCorrectionReply,
  family: string | null,
): HighlightAcceptedCorrections | null {
  if (reply.items.length > asked.length) return null;
  const sources = new Map(asked.map((line) => [line.id, line.text]));
  const accepted: HighlightAcceptedCorrections = {
    changed: new Map(),
    dropped: new Set(),
    refused: new Set(),
  };
  const seen = new Set<number>();
  for (const item of reply.items) {
    const heard = sources.get(item.id);
    if (heard === undefined || seen.has(item.id)) continue;
    seen.add(item.id);
    if (item.drop === true) {
      accepted.dropped.add(item.id);
      continue;
    }
    if (item.text === undefined) continue;
    const text = highlightCaptionText(item.text);
    const ok =
      text !== '' &&
      !introducesLinksOrMarkup(item.text, heard) &&
      lengthWithinBound(heard, text) &&
      (family === null || highlightScriptFamily(text) === family);
    if (!ok) {
      accepted.refused.add(item.id);
      continue;
    }
    if (text !== heard) accepted.changed.set(item.id, text);
  }
  const mostlyDropped =
    accepted.dropped.size > asked.length * HIGHLIGHT_CAPTION_CORRECTION_DROP_SHARE;
  return mostlyDropped ? null : accepted;
}

/**
 * The phrases after the corrections of every call (ids are positions in `phrases`). Lines of a call
 * that failed stay as heard. A heard line that was untrusted is dropped when its correction was
 * refused or its call failed.
 */
export function highlightApplyCorrections(
  phrases: readonly HighlightSpokenPhrase[],
  corrections: HighlightAcceptedCorrections,
  failedIds: ReadonlySet<number>,
  untrusted: ReadonlySet<number>,
): HighlightSpokenPhrase[] {
  const result: HighlightSpokenPhrase[] = [];
  for (const [id, phrase] of phrases.entries()) {
    const unsure = untrusted.has(id) && (failedIds.has(id) || corrections.refused.has(id));
    if (unsure || corrections.dropped.has(id)) continue;
    const text = corrections.changed.get(id);
    result.push(text === undefined ? phrase : { ...phrase, text });
  }
  return result;
}
