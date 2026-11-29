import { CITATION_ID_SEPARATORS } from '../constants/citation-markup.constants';
import { trimEndWhere, trimStartWhere } from './trim-characters.utility';
import { isWhitespace } from './whitespace.utility';

/**
 * The ids of one marker body, split on the separators with the blanks next to each separator
 * dropped (a blank at the very start or end of the body stays): exactly what splitting on the
 * regex `\s*[,;،؛，；、]\s*` (`u` flag) returned. One pass: that regex was retried from every
 * blank of a run that no separator follows.
 */
export function splitCitationIds(body: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let index = 0; index < body.length; index += 1) {
    if (CITATION_ID_SEPARATORS.has(body.charAt(index))) {
      parts.push(body.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(body.slice(start));
  const last = parts.length - 1;
  return parts.map((part, position) => {
    const leading = position > 0 ? trimStartWhere(part, isWhitespace) : part;
    return position < last ? trimEndWhere(leading, isWhitespace) : leading;
  });
}
