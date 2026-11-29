/**
 * The text from the first `{` to the last `}` after it, or null when there is
 * no such pair: what `/\{[\s\S]*\}/.exec(text)?.[0]` returned (the `u` flag
 * changes nothing for two ASCII characters). The greedy regex ran to the end
 * and back from EVERY `{` when no `}` followed, so a model reply of braces with
 * no closer was quadratic (~14 s on 200,000 characters); two index lookups are
 * not. Used to pull the JSON object out of a judge, critic, gate, planner,
 * consensus or verifier reply.
 */
export function firstToLastBraceSpan(text: string): string | null {
  const open = text.indexOf('{');
  if (open === -1) {
    return null;
  }
  const close = text.lastIndexOf('}');
  return close > open ? text.slice(open, close + 1) : null;
}
