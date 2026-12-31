import {
  MATH_DISPLAY_FENCE,
  MATH_SIGN_PATTERN,
  MATH_TOKEN_PATTERN,
} from '@/constants/markdown-math.constants';
import type { PreparedMarkdownMath } from '@/types/markdown-math.types';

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
