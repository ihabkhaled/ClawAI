import {
  MATH_DISPLAY_FENCE,
  MATH_SIGN_PATTERN,
  MATH_TOKEN_PATTERN,
  PUBLIC_MATH_MAX_DOLLARS,
} from '@/constants/markdown-math.constants';
import type { PreparedMarkdownMath } from '@/types/markdown-math.types';

/**
 * `prepareMarkdownMath` for a page a stranger can request: past the dollar cap the maths stays as
 * written, so a message made of formulas cannot make the server draw without bound.
 */
export function preparePublicMath(source: string): PreparedMarkdownMath {
  const math = prepareMarkdownMath(source);
  const dollars = math.markdown.split('$').length - 1;
  return dollars > PUBLIC_MATH_MAX_DOLLARS ? { markdown: source, hasMath: false } : math;
}

/**
 * `$$x$$` alone on its line, rewritten with the fences on their own lines: `remark-math` draws the
 * one-line form as small inline maths. `null` when other text shares the line (a sentence, a table cell).
 */
function displayBlock(source: string, offset: number, length: number, body: string): string | null {
  const before = source.slice(source.lastIndexOf('\n', offset - 1) + 1, offset);
  const end = source.indexOf('\n', offset + length);
  const after = source.slice(offset + length, end === -1 ? source.length : end);
  if (before.trim() !== '' || after.trim() !== '') {
    return null;
  }
  return [MATH_DISPLAY_FENCE, body, MATH_DISPLAY_FENCE].join(`\n${before}`);
}

/**
 * Readies model-written maths for `remark-math`: `\(x\)` and `\[x\]` become
 * dollar maths, and a dollar that does not open or close maths (a price) is
 * escaped. Code and URLs are left exactly as written.
 */
export function prepareMarkdownMath(source: string): PreparedMarkdownMath {
  if (!source.includes('$') && !source.includes('\\(') && !source.includes('\\[')) {
    return { markdown: source, hasMath: false };
  }
  let hasMath = false;
  const markdown = source.replace(MATH_TOKEN_PATTERN, (token: string, ...rest: unknown[]) => {
    const groups = rest.at(-1) as Record<string, string | undefined>;
    const offset = rest.at(-3) as number;
    const written = groups['maths']?.startsWith(MATH_DISPLAY_FENCE) === true;
    const display = written ? groups['maths']?.slice(2, -2) : groups['display'];
    if (display !== undefined && !display.includes('\n') && MATH_SIGN_PATTERN.test(display)) {
      const block = displayBlock(source, offset, token.length, display.trim());
      if (block !== null) {
        hasMath = true;
        return block;
      }
    }
    const bracketed = groups['inline'] ?? groups['display'];
    if (bracketed !== undefined) {
      // `\[1\]` is an escaped bracket, not maths: it has no maths sign.
      if (!MATH_SIGN_PATTERN.test(bracketed)) {
        return token;
      }
      hasMath = true;
      const fence = groups['display'] === undefined ? '$' : MATH_DISPLAY_FENCE;
      return `${fence}${groups['inline']?.trim() ?? bracketed}${fence}`;
    }
    if (groups['maths'] !== undefined) {
      hasMath = true;
    }
    return groups['lone'] === undefined ? token : '\\$';
  });
  return { markdown, hasMath };
}
