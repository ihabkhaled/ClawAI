import {
  CODE_FENCE_LINE_PATTERN,
  DIRECTION_IGNORED_TEXT_PATTERN,
  RTL_CHARACTER_PATTERN,
  RTL_LETTER_SHARE_THRESHOLD,
  STRONG_LETTER_PATTERN,
} from '@/constants/text-direction.constants';
import { TextDirection } from '@/enums/text-direction.enum';
import type { DirectionLine } from '@/types/text-direction.types';

/** True when the text holds at least one right-to-left letter. */
export function hasRtlLetter(text: string): boolean {
  return (text.match(STRONG_LETTER_PATTERN) ?? []).some((letter) =>
    RTL_CHARACTER_PATTERN.test(letter),
  );
}

/**
 * The base direction of one block of text: right to left when its first strong
 * letter is RTL, or when RTL letters are at least 30% of all letters. Inline
 * code and URLs do not vote. `undefined` means "no letters, inherit".
 */
export function resolveTextDirection(text: string): TextDirection | undefined {
  const letters =
    text.replace(DIRECTION_IGNORED_TEXT_PATTERN, ' ').match(STRONG_LETTER_PATTERN) ?? [];
  const [first] = letters;
  if (first === undefined) {
    return undefined;
  }
  if (RTL_CHARACTER_PATTERN.test(first)) {
    return TextDirection.RTL;
  }
  const rtlCount = letters.filter((letter) => RTL_CHARACTER_PATTERN.test(letter)).length;
  return rtlCount / letters.length >= RTL_LETTER_SHARE_THRESHOLD
    ? TextDirection.RTL
    : TextDirection.LTR;
}

/**
 * Splits unrendered text into lines, each with its own direction. Lines inside
 * a fenced code block are code, so they read left to right.
 */
export function splitDirectionLines(content: string): DirectionLine[] {
  const lines = content.split('\n');
  let insideFence = false;
  return lines.map((line, index) => {
    const isFence = CODE_FENCE_LINE_PATTERN.test(line);
    const isCode = isFence || insideFence;
    insideFence = isFence ? !insideFence : insideFence;
    return {
      key: `line-${String(index)}`,
      text: index < lines.length - 1 ? `${line}\n` : line,
      direction: isCode ? TextDirection.LTR : resolveTextDirection(line),
    };
  });
}

/** The direction of a whole unrendered message: fenced code does not vote. */
export function resolvePlainTextDirection(content: string): TextDirection | undefined {
  let insideFence = false;
  const prose = content.split('\n').filter((line) => {
    const isFence = CODE_FENCE_LINE_PATTERN.test(line);
    const isCode = isFence || insideFence;
    insideFence = isFence ? !insideFence : insideFence;
    return !isCode;
  });
  return resolveTextDirection(prose.join('\n'));
}

/**
 * `dir` for a text field. `auto` follows what is being typed; an empty field
 * keeps the page direction, so an Arabic placeholder on the Arabic UI does not
 * jump to the left (`auto` resolves an empty value to left to right).
 */
export function textFieldDirection(value: string): 'auto' | undefined {
  return value.length > 0 ? 'auto' : undefined;
}
