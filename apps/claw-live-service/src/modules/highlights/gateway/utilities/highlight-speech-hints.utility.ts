import type { HighlightPlatformModelRef } from '@claw/shared-types';

import { baseLanguage, scriptLanguage } from '../../../../common/utilities/language.utility';
import { highlightResearchBriefSchema } from '../../contracts/schemas/highlight-research-brief.schema';
import { HighlightSpeechProvider } from '../../analysis/enums/highlight-speech-provider.enum';
import type { HighlightSpeechHints } from '../../analysis/types/highlight-analysis.types';
import { HIGHLIGHT_ANGLE_PATTERN } from '../../research/constants/highlight-untrusted-text.constants';
import { highlightBriefTerms } from '../../research/utilities/highlight-brief-terms.utility';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import {
  HIGHLIGHT_SPEECH_CONTEXT_MAX_CHARS,
  HIGHLIGHT_SPEECH_MODELS_MAX,
  HIGHLIGHT_SPEECH_TERM_MAX_CHARS,
  HIGHLIGHT_SPEECH_TITLE_MAX_CHARS,
} from '../constants/highlight-gateway-source.constants';

/** Plain one-line text for file-service's background block: no link, markup or angle bracket. */
function cleanSpeechText(raw: string, maxChars: number): string {
  return cleanHighlightText(raw, maxChars).replaceAll(HIGHLIGHT_ANGLE_PATTERN, '').trim();
}

function speechProviderOf(connector: string): HighlightSpeechProvider | undefined {
  return Object.values(HighlightSpeechProvider).find(
    (provider) => provider === connector.toUpperCase(),
  );
}

/**
 * The language the TITLE's own script names (`ar` for Arabic letters), else undefined. A Latin title
 * says nothing (too many languages share it), and the user's output language is never used: it is
 * the language the clips are WRITTEN in, not the one the video is SPOKEN in.
 */
export function highlightSpeechLanguageHint(title: string | null | undefined): string | undefined {
  return typeof title !== 'string'
    ? undefined
    : (scriptLanguage(cleanSpeechText(title, HIGHLIGHT_SPEECH_TITLE_MAX_CHARS)) ?? undefined);
}

/**
 * The language the stored brief says the event is held in (`eventLanguage`, else `sourceLanguage`) as a
 * base code (`ar`), or undefined when there is no readable brief or it names none. This is the research's
 * own knowledge of the video, so it comes before the title's script. Only the clip path uses it: the
 * whole-video pass runs before the brief exists.
 */
export function highlightSpeechBriefLanguage(job: { contextBrief: unknown }): string | undefined {
  const parsed = highlightResearchBriefSchema.safeParse(job.contextBrief);
  return parsed.success
    ? (baseLanguage(parsed.data.eventLanguage ?? parsed.data.sourceLanguage) ?? undefined)
    : undefined;
}

/**
 * The speech terms a job has: the stored brief's names and terms, through `highlightBriefTerms` (the
 * one reader of the brief, never a second). This is the seam for "speech terms for job": `[]` when
 * there is no brief (today RESEARCH runs after TRANSCRIBE, so a first pass has none; a continued job
 * has it). Angle brackets are stripped again here because the context is a data block for the model.
 */
export function highlightSpeechTermsOfJob(job: { contextBrief: unknown }): string[] {
  return highlightBriefTerms(job.contextBrief, undefined, HIGHLIGHT_SPEECH_CONTEXT_MAX_CHARS)
    .map((term) => cleanSpeechText(term, HIGHLIGHT_SPEECH_TERM_MAX_CHARS))
    .filter((term) => term !== '');
}

/** "Title: x. Terms: a, b, c" within the bound, or undefined when there is nothing to say. */
export function highlightSpeechContext(
  title: string | null | undefined,
  terms: readonly string[],
): string | undefined {
  const cleanTitle =
    typeof title !== 'string' ? '' : cleanSpeechText(title, HIGHLIGHT_SPEECH_TITLE_MAX_CHARS);
  const titlePart = cleanTitle === '' ? '' : `Title: ${cleanTitle}`;
  const kept: string[] = [];
  for (const term of terms) {
    const withTerm = [...kept, term].join(', ');
    if (`${titlePart}. Terms: ${withTerm}`.length > HIGHLIGHT_SPEECH_CONTEXT_MAX_CHARS) break;
    kept.push(term);
  }
  const termsPart = kept.length === 0 ? '' : `Terms: ${kept.join(', ')}`;
  const context = [titlePart, termsPart].filter((part) => part !== '').join('. ');
  return context === '' ? undefined : context;
}

/** The pinned policy's speech chain as file-service's `models`: its two connectors, at most three. */
export function highlightSpeechModels(
  chain: readonly HighlightPlatformModelRef[] | undefined,
): HighlightSpeechHints['models'] {
  const models: NonNullable<HighlightSpeechHints['models']> = [];
  for (const ref of chain ?? []) {
    const provider = speechProviderOf(ref.connector);
    if (provider === undefined) continue;
    models.push({ provider, model: ref.model });
    if (models.length === HIGHLIGHT_SPEECH_MODELS_MAX) break;
  }
  return models.length === 0 ? undefined : models;
}

/** Everything the API tells file-service for one job; keys with nothing to say are left out. */
export function highlightSpeechHints(input: {
  title: string | null | undefined;
  terms: readonly string[];
  chain: readonly HighlightPlatformModelRef[] | undefined;
  /** What the brief says is spoken; wins over the title's script when there is one. */
  language?: string | undefined;
}): HighlightSpeechHints {
  const languageHint = input.language ?? highlightSpeechLanguageHint(input.title);
  const context = highlightSpeechContext(input.title, input.terms);
  const models = highlightSpeechModels(input.chain);
  return {
    ...(languageHint === undefined ? {} : { languageHint }),
    ...(context === undefined ? {} : { context }),
    ...(models === undefined ? {} : { models }),
  };
}
