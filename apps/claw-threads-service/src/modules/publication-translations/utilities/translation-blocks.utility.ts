import {
  MARKDOWN_BLOCK_FENCE_PATTERN,
  MARKDOWN_MATH_FENCE,
  MARKDOWN_TABLE_DIVIDER_CHARACTERS_PATTERN,
} from '../constants/publication-translation.constants';

/**
 * Reads Markdown line by line and says for each line whether it ends inside a block that may hold
 * blank lines: a backtick or tilde code fence, or `$$` maths. Only its own kind closes a fence.
 */
export function createBlockTracker(): (line: string) => boolean {
  let fence = '';
  return (line) => {
    const text = line.trim();
    if (fence === '') {
      fence =
        MARKDOWN_BLOCK_FENCE_PATTERN.exec(text)?.[0] ??
        (text === MARKDOWN_MATH_FENCE ? MARKDOWN_MATH_FENCE : '');
    } else if (
      fence === MARKDOWN_MATH_FENCE
        ? text === fence
        : text.startsWith(fence) && text === fence.charAt(0).repeat(text.length)
    ) {
      fence = '';
    }
    return fence !== '';
  };
}

/** Whether a block is still open where the text ends. */
export function hasOpenBlock(text: string): boolean {
  const track = createBlockTracker();
  return text.split('\n').reduce((_open, line) => track(line), false);
}

/** Table divider rows (`|---|:-:|`) outside code: one per table. */
export function countTables(text: string): number {
  const track = createBlockTracker();
  return text.split('\n').filter((line) => {
    const inside = track(line);
    return (
      !inside &&
      line.includes('|') &&
      line.includes('---') &&
      MARKDOWN_TABLE_DIVIDER_CHARACTERS_PATTERN.test(line)
    );
  }).length;
}
