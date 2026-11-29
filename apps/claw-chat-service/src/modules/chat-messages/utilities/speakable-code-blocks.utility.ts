import { isLineTerminator } from '../../../common/utilities/line-terminator.utility';
import { SPEAKABLE_FENCE_MARKER_LENGTH } from '../constants/speakable-text.constants';

/*
 * The fenced-code step of `toSpeakableText`, as one forward pass. It returns
 * exactly what the multiline pattern named below returned
 * (`speakable-markdown-parity.spec.ts` runs both on generated inputs). The
 * pattern's opening line, `[^\n]*\n`, runs to the end of the reply and backs off
 * one character at a time when no `\n` follows, from EVERY fence marker that
 * starts after a U+2028, U+2029 or `\r` (these end a line for `^` but not for
 * `[^\n]`): 100,000 characters of "```" and U+2028 held the event loop ~0.7 s.
 * Here the next `\n` and the closing fence are each looked for once.
 */

/**
 * A fenced block (opening marker line, body, closing marker line or the end of
 * the reply) becomes a paragraph break. Was
 * `/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm` with `'\n\n'`:
 * a marker at a line start opens a block when a `\n` follows it; the block ends
 * at the end of the first later line that starts with the same marker (the line
 * is taken to its `\n`), or at the end of the reply when none does.
 */
export function replaceFencedCodeBlocks(text: string): string {
  let output = '';
  let copied = 0;
  let from = 0;
  for (;;) {
    const start = nextFenceStart(text, from);
    if (start === -1) {
      break;
    }
    // The opening line runs to the first `\n` after the marker. With none, this
    // fence opens nothing and neither can a later one.
    const openingEnd = text.indexOf('\n', start + SPEAKABLE_FENCE_MARKER_LENGTH);
    if (openingEnd === -1) {
      break;
    }
    const end = fenceEnd(
      text,
      text.slice(start, start + SPEAKABLE_FENCE_MARKER_LENGTH),
      openingEnd + 1,
    );
    output += `${text.slice(copied, start)}\n\n`;
    copied = end;
    from = end;
  }
  return output + text.slice(copied);
}

/** The first line start at or after `from` where a fence marker begins, or -1. */
function nextFenceStart(text: string, from: number): number {
  for (let index = from; index + SPEAKABLE_FENCE_MARKER_LENGTH <= text.length; index += 1) {
    if (
      isLineStart(text, index) &&
      (text.startsWith('```', index) || text.startsWith('~~~', index))
    ) {
      return index;
    }
  }
  return -1;
}

/**
 * Where a block opened with `marker` ends, searching from `from`: the end of
 * the first line that starts with `marker` (before its `\n`, or the reply's
 * end), else the end of the reply.
 */
function fenceEnd(text: string, marker: string, from: number): number {
  let index = from;
  for (;;) {
    const close = text.indexOf(marker, index);
    if (close === -1) {
      return text.length;
    }
    if (isLineStart(text, close)) {
      const lineBreak = text.indexOf('\n', close + SPEAKABLE_FENCE_MARKER_LENGTH);
      return lineBreak === -1 ? text.length : lineBreak;
    }
    index = close + 1;
  }
}

/** `^` under the `m` flag: the start of the text, or right after a line terminator. */
function isLineStart(text: string, index: number): boolean {
  return index === 0 || isLineTerminator(text.charCodeAt(index - 1));
}
