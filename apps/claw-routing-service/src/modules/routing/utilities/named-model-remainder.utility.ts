import { trimEdgeCharacters } from '../../../common/utilities/edge-trim.utility';
import {
  NAMED_MODEL_REMAINDER_EDGE_PUNCTUATION,
  NAMED_MODEL_SPACED_PUNCTUATION,
  NAMED_MODEL_TRAILING_FILLER,
  NAMED_MODEL_WHITESPACE,
} from '../constants/named-model-directive.constants';

function isWhitespace(character: string): boolean {
  return NAMED_MODEL_WHITESPACE.test(character);
}

function isRemainderEdge(character: string): boolean {
  return isWhitespace(character) || NAMED_MODEL_REMAINDER_EDGE_PUNCTUATION.includes(character);
}

/** `text.replaceAll(/\s+([.,!?;:])/gu, '$1')`, one pass: a whitespace run before punctuation goes. */
function dropSpaceBeforePunctuation(text: string): string {
  const parts: string[] = [];
  let index = 0;
  while (index < text.length) {
    if (!isWhitespace(text.charAt(index))) {
      parts.push(text.charAt(index));
      index += 1;
      continue;
    }
    let runEnd = index + 1;
    while (runEnd < text.length && isWhitespace(text.charAt(runEnd))) {
      runEnd += 1;
    }
    const next = text.charAt(runEnd);
    if (next === '' || !NAMED_MODEL_SPACED_PUNCTUATION.includes(next)) {
      parts.push(text.slice(index, runEnd));
    }
    index = runEnd;
  }
  return parts.join('');
}

/** `text.replaceAll(/\s+(?:and|then|please)$/giu, '')`, read from the end. */
function dropTrailingFiller(text: string): string {
  let wordStart = text.length;
  while (wordStart > 0 && !isWhitespace(text.charAt(wordStart - 1))) {
    wordStart -= 1;
  }
  if (wordStart === 0 || !NAMED_MODEL_TRAILING_FILLER.test(text.slice(wordStart))) {
    return text;
  }
  let runStart = wordStart - 1;
  while (runStart > 0 && isWhitespace(text.charAt(runStart - 1))) {
    runStart -= 1;
  }
  return text.slice(0, runStart);
}

/**
 * What is left of a request once the directive is cut out, tidied: whitespace
 * runs become one space, no space before punctuation, no leading or trailing
 * space / `,` / `;` / `:` / `-`, and no dangling "and" / "then" / "please".
 *
 * The same result as the regex chain it replaces, whose trim step
 * (`/^[\s,;:-]+|[\s,;:-]+$/gu`) was quadratic on a run of those characters inside
 * the message: 3.9 s on 100,000 commas (measured 2026-11-29), on a chat message.
 * Every step here reads each character a bounded number of times.
 */
export function tidyNamedModelRemainder(text: string): string {
  const collapsed = text.replaceAll(/\s+/gu, ' ');
  const tightened = dropSpaceBeforePunctuation(collapsed);
  return dropTrailingFiller(trimEdgeCharacters(tightened, isRemainderEdge));
}
