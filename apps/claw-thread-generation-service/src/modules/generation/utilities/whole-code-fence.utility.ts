import {
  CODE_FENCE,
  CODE_FENCE_LABEL_MAX_CHARS,
  CODE_FENCE_LINE_FEED,
} from '../constants/code-fence.constants';
import { isWhitespace } from './whitespace.utility';

/**
 * The text inside a fence that wraps the WHOLE reply, or null when it is not wrapped: blanks, an
 * opening fence with an optional `label`, blanks up to and including their last line feed, the
 * body, an optional line feed, a closing fence that is the last non-blank text, blanks. The same
 * capture as `^\s*```(?:label)?\s*\n([\s\S]*?)\n?```\s*$` (`iu`), found with a few linear scans:
 * the closing fence can only be the last three non-blank characters.
 */
export function wholeCodeFenceBody(text: string, label: RegExp): string | null {
  let open = 0;
  while (open < text.length && isWhitespace(text.charAt(open))) open += 1;
  if (!text.startsWith(CODE_FENCE, open)) return null;
  let afterLabel = open + CODE_FENCE.length;
  const word = label.exec(text.slice(afterLabel, afterLabel + CODE_FENCE_LABEL_MAX_CHARS));
  if (word) afterLabel += word[0].length;
  let lastLineFeed = -1;
  let blank = afterLabel;
  while (blank < text.length && isWhitespace(text.charAt(blank))) {
    if (text.charAt(blank) === CODE_FENCE_LINE_FEED) lastLineFeed = blank;
    blank += 1;
  }
  // Without the label the blanks would start at its first letter, so a missing line feed is final.
  if (lastLineFeed < 0) return null;
  const bodyStart = lastLineFeed + 1;
  let end = text.length;
  while (end > 0 && isWhitespace(text.charAt(end - 1))) end -= 1;
  const close = end - CODE_FENCE.length;
  if (close < bodyStart || !text.startsWith(CODE_FENCE, close)) return null;
  const bodyEnd =
    close > bodyStart && text.charAt(close - 1) === CODE_FENCE_LINE_FEED ? close - 1 : close;
  return text.slice(bodyStart, bodyEnd);
}
