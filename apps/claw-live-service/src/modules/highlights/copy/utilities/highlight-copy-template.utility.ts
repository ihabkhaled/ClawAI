// The text every clip has from the moment selection creates it, built from what is already known.
// COPY replaces it with the lead pick's text; when that cannot be had (an invalid or refused reply,
// a model that stays unreachable) this stays, so no clip is ever left without text.

import { isInLanguage } from '../../../../common/utilities/language.utility';
import { HIGHLIGHT_TITLE_MAX_CHARS } from '../../contracts/constants/highlight-limits.constants';
import {
  HIGHLIGHT_TEMPLATE_FALLBACK_TITLE,
  HIGHLIGHT_TEMPLATE_MAX_ENTITY_TAGS,
  HIGHLIGHT_TEMPLATE_MAX_TITLE_WORD_TAGS,
  HIGHLIGHT_TEMPLATE_MIN_TAG_WORD_CHARS,
  HIGHLIGHT_TEMPLATE_SOURCE_TITLE_MAX_CHARS,
  HIGHLIGHT_TEMPLATE_TAG,
} from '../constants/highlight-copy.constants';
import type { HighlightClipCopy, HighlightTemplateCopyInput } from '../types/highlight-copy.types';
import {
  buildHighlightTags,
  cleanHighlightCopyLine,
  cutHighlightAtWord,
  sanitizeHighlightDescription,
  sanitizeHighlightTitle,
} from './highlight-copy-text.utility';

/** `m:ss`, or `h:mm:ss` from an hour on: a position in the source. */
export function highlightTimestamp(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1_000));
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours === 0
    ? `${String(minutes)}:${seconds}`
    : `${String(hours)}:${String(minutes).padStart(2, '0')}:${seconds}`;
}

function titleOf(reason: string, sourceTitle: string, rank: number): string {
  if (reason !== '') return sanitizeHighlightTitle(reason);
  const suffix = ` #${String(rank)}`;
  const named =
    sourceTitle === ''
      ? HIGHLIGHT_TEMPLATE_FALLBACK_TITLE
      : cutHighlightAtWord(sourceTitle, HIGHLIGHT_TITLE_MAX_CHARS - suffix.length);
  return `${named}${suffix}`;
}

function tagsOf(input: HighlightTemplateCopyInput, sourceTitle: string): string {
  const entities = (input.brief?.entities ?? [])
    .slice(0, HIGHLIGHT_TEMPLATE_MAX_ENTITY_TAGS)
    .map((entity) => entity.name);
  const titleWords = (sourceTitle.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
    .filter((word) => [...word].length >= HIGHLIGHT_TEMPLATE_MIN_TAG_WORD_CHARS)
    .slice(0, HIGHLIGHT_TEMPLATE_MAX_TITLE_WORD_TAGS);
  return buildHighlightTags([
    input.brief?.topic ?? '',
    ...entities,
    ...titleWords,
    input.category.toLowerCase().replaceAll('_', ' '),
    HIGHLIGHT_TEMPLATE_TAG,
  ]);
}

export function highlightTemplateCopy(input: HighlightTemplateCopyInput): HighlightClipCopy {
  const sourceTitle = cleanHighlightCopyLine(
    input.sourceTitle ?? '',
    HIGHLIGHT_TEMPLATE_SOURCE_TITLE_MAX_CHARS,
  );
  const said = cleanHighlightCopyLine(input.reason, HIGHLIGHT_TEMPLATE_SOURCE_TITLE_MAX_CHARS);
  // A description of the moment is used only when it is in the language the user asked for.
  const reason = said !== '' && isInLanguage(said, input.language) ? said : '';
  const range = `${highlightTimestamp(input.startMs)} - ${highlightTimestamp(input.endMs)}`;
  return {
    title: titleOf(reason, sourceTitle, input.rank),
    description: sanitizeHighlightDescription(
      [reason, sourceTitle, range].filter((item) => item !== '').join('\n\n'),
    ),
    tags: tagsOf(input, sourceTitle),
  };
}
