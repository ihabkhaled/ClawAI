import { stripFragmentTags } from './html-fragment.util';
import { decodeEntities } from '../../../common/utilities/html-entities.utility';
import { SOCIAL_MAX_COUNT_PARTS } from './social-adapter.constants';

/** An HTML fragment as plain text: paragraphs and line breaks kept, markup gone, entities decoded once. */
export function fragmentToText(html: string, maxInput = 100_000): string {
  const text = stripFragmentTags(html.slice(0, maxInput));
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replaceAll(/\s+/gu, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/** The caption with one honest line of public counts under it (the record has no field for counts). */
export function withCounts(
  caption: string | undefined,
  counts: readonly (string | undefined)[],
): string | undefined {
  const parts = counts
    .filter((part): part is string => part !== undefined && part.length > 0)
    .slice(0, SOCIAL_MAX_COUNT_PARTS);
  if (parts.length === 0) {
    return caption;
  }
  const line = `[Public counts: ${parts.join(', ')}]`;
  return caption === undefined || caption.length === 0 ? line : `${caption}\n\n${line}`;
}

export function count(value: number | undefined, label: string): string | undefined {
  return value === undefined ? undefined : `${value} ${label}`;
}
