import type { ShieldedMarkdown } from '@/types/answer-export.types';

const FENCE_OPEN = /^([\s>]*)(`{3,}|~{3,})/u;
const QUOTE_MARK = /^\s*>\s?/u;
const BACKTICK_RUN = /`+/gu;
/** Never written by a person, so it cannot collide with the answer's own text. */
const MARK = '\u0000';
const MARK_PATTERN = /\u0000(\d+)\u0000/gu;

/** A quoted line without its `>` marks; the indentation of the code after them stays. */
function withoutQuoteMarks(line: string): string {
  let rest = line;
  while (QUOTE_MARK.test(rest)) {
    rest = rest.replace(QUOTE_MARK, '');
  }
  return rest;
}

/** Whether `line` closes a block opened by `fence`: the same character, at least as long, alone. */
function closesFence(line: string, fence: string): boolean {
  const rest = withoutQuoteMarks(line).trim();
  return rest.length >= fence.length && rest === fence.charAt(0).repeat(rest.length);
}

/** Inline code spans of one line: each backtick run pairs with the next run of its own length. */
function shieldInline(line: string, hold: (code: string) => string): string {
  const runs = [...line.matchAll(BACKTICK_RUN)];
  const byLength = new Map<number, number[]>();
  for (const [at, run] of runs.entries()) {
    const list = byLength.get(run[0].length) ?? [];
    list.push(at);
    byLength.set(run[0].length, list);
  }
  const used = new Map<number, number>();
  let output = '';
  let copiedUpTo = 0;
  for (const [at, run] of runs.entries()) {
    if (run.index < copiedUpTo) {
      continue;
    }
    const length = run[0].length;
    const same = byLength.get(length) ?? [];
    let next = used.get(length) ?? 0;
    while (next < same.length && (same[next] ?? 0) <= at) {
      next += 1;
    }
    used.set(length, next);
    const closing = runs[same[next] ?? -1];
    if (closing === undefined) {
      continue;
    }
    output +=
      line.slice(copiedUpTo, run.index) +
      hold(line.slice(run.index + length, closing.index).trim());
    copiedUpTo = closing.index + length;
  }
  return output + line.slice(copiedUpTo);
}

/**
 * Takes every code block and inline code span out of the Markdown, so the text rules never touch
 * code. `restore` puts the code back, without its fences and backticks.
 */
export function shieldMarkdownCode(markdown: string): ShieldedMarkdown {
  const held: string[] = [];
  const hold = (code: string): string => `${MARK}${String(held.push(code) - 1)}${MARK}`;
  const output: string[] = [];
  let fence = '';
  let quoted = false;
  let body: string[] = [];
  for (const line of markdown.replaceAll(MARK, '').split('\n')) {
    if (fence !== '') {
      if (closesFence(line, fence)) {
        output.push(hold(body.join('\n')));
        fence = '';
      } else {
        body.push(quoted ? withoutQuoteMarks(line) : line);
      }
      continue;
    }
    const opener = FENCE_OPEN.exec(line);
    if (opener === null) {
      output.push(shieldInline(line, hold));
      continue;
    }
    quoted = opener[1]?.includes('>') === true;
    fence = opener[2] ?? '';
    body = [];
  }
  if (fence !== '') {
    output.push(hold(body.join('\n')));
  }
  return {
    text: output.join('\n'),
    restore: (text) => text.replaceAll(MARK_PATTERN, (_all, at: string) => held[Number(at)] ?? ''),
  };
}
